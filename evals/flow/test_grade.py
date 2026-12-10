"""Tests of the flow grader. Run: python3 -m unittest discover -s evals/flow

They read the fixture sessions beside this file, never the user's real sessions.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
FIXTURES = os.path.join(HERE, "fixtures", "sessions")
GRADE = os.path.join(HERE, "grade.py")
SESSION_A = "01aaaaaa-0000-7000-8000-000000000001"
SESSION_B = "01bbbbbb-0000-7000-8000-000000000005"
PATH_A = os.path.join(FIXTURES, "--work-proj--", "2026-11-20T10-00-00-000Z_" + SESSION_A + ".jsonl")

sys.path.insert(0, HERE)
import grade  # noqa: E402


def read(path):
    with open(path) as fh:
        return fh.read()


def put(path, text, mode="w"):
    with open(path, mode) as fh:
        fh.write(text)


def run(*args):
    return subprocess.run([sys.executable, GRADE, *args], capture_output=True, text=True, cwd=REPO)


def report(*extra):
    out = os.path.join(tempfile.mkdtemp(), "report.md")
    p = run("--report", "--sessions", FIXTURES, "--since", "2026-01-01", "--out", out, *extra)
    text = read(out) if os.path.exists(out) else ""
    return p, text


def rubric():
    return {e["id"]: e for e in grade.load_rubric()}


# ---------------------------------------------------------------- 1. Home

class Home(unittest.TestCase):
    def test_npm_test_runs_these_tests(self):
        script = json.loads(read(os.path.join(REPO, "package.json")))["scripts"]["test"]
        self.assertIn("evals/flow", script)

    def test_no_absolute_path_of_one_machine(self):
        src = read(GRADE)
        self.assertIsNone(re.search(r"/Users/|/home/|/opt/", src))
        self.assertEqual(grade.DEFAULT_SESSIONS, os.path.expanduser("~/.pi/agent/sessions"))

    def test_report_reads_the_sessions_directory_option(self):
        p, text = report()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn(SESSION_A, text)

    def test_report_refuses_an_output_inside_the_repository(self):
        out = os.path.join(HERE, "report.md")
        p = run("--report", "--sessions", FIXTURES, "--since", "2026-01-01", "--out", out)
        self.assertEqual(p.returncode, 2)
        self.assertFalse(os.path.exists(out))


# ---------------------------------------------------------------- 2. Rubric as data

class Rubric(unittest.TestCase):
    def test_every_rule_line_has_an_entry_and_every_entry_a_rule(self):
        missing, orphans = grade.coverage(REPO, grade.load_rubric())
        self.assertEqual(missing, [], "rule lines without a rubric entry")
        self.assertEqual(orphans, [], "rubric entries without a rule line")

    def test_coverage_finds_a_new_rule_and_a_removed_rule(self):
        d = tempfile.mkdtemp()
        os.makedirs(os.path.join(d, "docs"))
        for name, body in (("AGENTS.md", "# A\n\n- Keep one.\n- Add two,\n  over two lines.\n"),
                           ("docs/WORKFLOW.md", "# W\n"), ("docs/ORCHESTRATION.md", "# O\n"),
                           ("docs/PLANNING.md", "# P\n")):
            put(os.path.join(d, name), body)
        entries = [dict(id="A1", doc="AGENTS.md", text="Keep one.", tag="unmeasured"),
                   dict(id="A2", doc="AGENTS.md", text="Gone.", tag="unmeasured")]
        missing, orphans = grade.coverage(d, entries)
        self.assertEqual(missing, [("AGENTS.md", "Add two, over two lines.")])
        self.assertEqual([e["id"] for e in orphans], ["A2"])

    def test_each_entry_has_its_fields_and_one_known_tag(self):
        ids = set()
        for e in grade.load_rubric():
            self.assertTrue(e["id"] and e["doc"] and e["text"], e)
            self.assertIn(e["tag"], {"hook", "script", "judge", "unmeasured"}, e)
            if e["tag"] in ("script", "judge"):
                self.assertTrue(e.get("question"), e)
            self.assertNotIn(e["id"], ids)
            ids.add(e["id"])

    def test_tags_the_brief_settled(self):
        r = rubric()
        for i in ("W31", "W32", "W21"):
            self.assertEqual(r[i]["tag"], "judge", i)
        # A rule is a hook only when main-loop-guard or review-guard imposes its whole line.
        self.assertEqual({e["id"] for e in grade.load_rubric() if e["tag"] == "hook"}, {"O6", "O14", "O23", "W50"})
        # A pattern over free prompt text cannot tell whether criteria are listed, so a reviewer answers these.
        for i in ("W34", "W37", "O1", "O21", "W27", "W14"):
            self.assertEqual(r[i]["tag"], "judge", i)
        for i in ("O7", "O19"):
            self.assertEqual(r[i]["tag"], "script", i)
        self.assertEqual({e["id"] for e in grade.load_rubric() if e["tag"] == "script"}, set(grade.SCRIPT_RULES))

    def test_each_script_method_is_labelled_truthfully(self):
        # Only O7 reads a field. Every other script answer rests on patterns, so it is heuristic.
        self.assertEqual({i for i, m in grade.SCRIPT_RULES.items() if m == "exact"}, {"O7"})
        self.assertEqual(set(grade.SCRIPT_RULES.values()), {"exact", "heuristic"})

    def test_script_questions_measure_their_own_rule_line(self):
        r = rubric()
        self.assertIn("criterion by criterion", r["W27"]["question"])
        self.assertIn("parent branch", r["W27"]["question"])
        self.assertIn("a file the user named", r["O19"]["question"])
        self.assertIn("agent rules and skills, `.agents/` outside `artifacts/`", r["O19"]["question"])
        self.assertIn("context-gathering lookup", r["A15"]["question"])
        self.assertNotIn("O5", r)


# ---------------------------------------------------------------- 3. Script questions and measures

class Measures(unittest.TestCase):
    def setUp(self):
        self.children = grade.child_index(FIXTURES)
        self.a = grade.grade_session(PATH_A, self.children)

    def test_costs_read_the_child_session_files(self):
        m = self.a["measures"]
        self.assertAlmostEqual(m["cost_main"], 2.0)
        self.assertAlmostEqual(m["cost_sub"], 5.0)   # not 1.0 of details.cost, not the fork's 100

    def test_failed_or_stopped_subagents(self):
        self.assertEqual(self.a["measures"]["failed"], 2)

    def test_corrections_the_user_asked_for(self):
        self.assertEqual(self.a["measures"]["corrections"], 1)

    def test_script_answers_cite_entries(self):
        ans = self.a["answers"]
        self.assertEqual(ans["O7"]["answer"], "no")
        self.assertEqual(ans["O7"]["entries"], ["a0000003"])
        self.assertNotIn("W27", ans)
        self.assertNotIn("W14", ans)
        self.assertEqual(ans["O19"]["answer"], "yes")
        self.assertEqual(ans["W28"]["answer"], "yes")
        self.assertEqual(ans["W1"]["answer"], "yes")
        self.assertEqual(ans["A14"]["answer"], "no")
        self.assertEqual(ans["A15"]["answer"], "yes")
        self.assertEqual(ans["O9"]["answer"], "n.a.")
        self.assertEqual(set(ans), set(grade.SCRIPT_RULES))

    def lookups(self, *calls, user="task", cwd="/work/proj"):
        ev = [dict(kind="user", id="u1", text=user, automated=False)]
        ev += [dict(kind="call", id=f"c{i}", name=name, args=args, type=None) for i, (name, args) in enumerate(calls)]
        return grade.script_answers(ev, cwd)

    def test_w1_accepts_a_notes_file_under_tmp_or_in_the_project_scratch_directory(self):
        worker = dict(kind="call", id="w1", name="Agent", args=dict(prompt="build"), type="worker")

        def w1(name, path):
            args = dict(command=path) if name == "bash" else dict(path=path)
            call = dict(kind="call", id="c1", name=name, args=args, type=None)
            return grade.script_answers([worker, call], "/work/proj")["W1"]["answer"]
        for name, path in (("write", "/tmp/work/notes.md"), ("write", "/work/proj/.agents/artifacts/work/notes.md"),
                           ("edit", ".agents/artifacts/work/notes.md"), ("read", ".agents/artifacts/work/notes.md"),
                           ("bash", "cat > /tmp/work/notes.md <<'EOF'"),
                           ("bash", "cat > .agents/artifacts/work/notes.md <<'EOF'"),
                           ("bash", "printf x >> /work/proj/.agents/artifacts/work/register.md")):
            self.assertEqual(w1(name, path), "yes", (name, path))
        for name, path in (("write", "/work/proj/docs/notes.md"), ("write", "/work/proj/.agents/notes.md"),
                           ("write", ".agents/docs/notes.md"), ("read", ".agents/artifacts/work/other.md"),
                           ("read", ".agents/artifacts/notes.md"), ("write", ".agents/artifacts/notes.md"),
                           ("bash", "cat > .agents/artifacts/notes.md <<'EOF'"),
                           ("bash", "cat > docs/notes.md <<'EOF'"),
                           ("write", ".agents/artifacts/work/design.md"), ("edit", ".agents/artifacts/work/deep/notes.md"),
                           ("write", "/work/proj/.agents/artifacts/work/other.md"),
                           ("bash", "cat > .agents/artifacts/work/design.md <<'EOF'"),
                           ("bash", "tee /work/proj/.agents/artifacts/work/deep/register.md")):
            self.assertEqual(w1(name, path), "no", (name, path))
        self.assertEqual(w1("write", "/tmp/work/design.md"), "yes")

    def build(self, cwd, *calls, proof="git status --short"):
        """A session of the main loop. proof is a git command that ran in cwd and exited 0, or None."""
        ev = []
        if proof:
            ev.append(dict(kind="call", id="g0", name="bash", args=dict(command=proof), type=None,
                           result=dict(error=False, text="")))
        ev += [dict(kind="call", id=f"c{i}", name=n, args=a, type="verifier" if n == "Agent" else None)
               for i, (n, a) in enumerate(calls)]
        return grade.script_answers(ev, cwd)

    def test_w28_grades_a_review_of_a_change_the_main_loop_built_without_a_worker(self):
        review = "Review the diff of this branch"

        def w28(edit_path, prompt, cwd="/work/proj"):
            return self.build(cwd, ("edit", dict(path=edit_path)), ("Agent", dict(prompt=prompt)))["W28"]["answer"]
        self.assertEqual(w28("docs/WORKFLOW.md", review + " against the base main."), "yes")
        self.assertEqual(w28("docs/WORKFLOW.md", review + "."), "no")
        self.assertEqual(w28("/tmp/work/notes.md", review + "."), "n.a.")
        for path in ("/work/vault/specs/flag.md", "specs/flag.md", ".specs/flag.md",
                     ".agents/artifacts/work/register.md", "/tmp/work/design.md", "/private/tmp/work/register.md"):
            self.assertEqual(w28(path, review + "."), "n.a.", path)
        # A skill named research or a docs/specs folder is a change, not a vault.
        for path in ("skills/research/SKILL.md", "docs/specs/README.md", "skills/assets/SKILL.md"):
            self.assertEqual(w28(path, review + "."), "no", path)
        # A vault folder counts below the checkout root only: the root itself may live in a folder of that name.
        for cwd in ("/Users/u/research/proj", "/Users/u/assets/proj", "/Users/u/specs/proj"):
            self.assertEqual(w28("README.md", review + ".", cwd), "no", cwd)
            self.assertEqual(w28("specs/flag.md", review + ".", cwd), "n.a.", cwd)

    def test_the_session_directory_is_a_checkout_only_when_the_session_shows_a_repository(self):
        page = ("write", dict(path="/tmp/work/index.html"))
        for rid in ("W1", "A14", "W28"):
            self.assertEqual(self.build("/work/proj", page)[rid]["answer"], "n.a.", rid)
        # A scratch directory under /tmp that no git command proved is no checkout.
        for rid in ("W1", "A14"):
            self.assertEqual(self.build("/tmp/work", page, proof=None)[rid]["answer"], "n.a.", rid)
        # A git command that failed, or ran in another directory, proves nothing.
        failed = [dict(kind="call", id="g0", name="bash", args=dict(command="git status"), type=None,
                       result=dict(error=True, text="fatal: not a git repository"))]
        text = [dict(kind="call", id="g0", name="bash", args=dict(command="git status"), type=None,
                     result=dict(error=False, text="fatal: not a git repository (or any parent)"))]
        for ev in (failed, text):
            ev.append(dict(kind="call", id="c1", name="write", args=dict(path="/tmp/work/index.html"), type=None))
            self.assertEqual(grade.script_answers(ev, "/tmp/work")["W1"]["answer"], "n.a.")
        for proof in ("git -C /elsewhere status", "cd /elsewhere && git status", "ls -la", "git init"):
            self.assertEqual(self.build("/tmp/work", page, proof=proof)["W1"]["answer"], "n.a.", proof)
        # A repository checkout under /tmp is a checkout when a git command ran in it.
        doc = ("edit", dict(path="/tmp/pi-config-work/docs/WORKFLOW.md"))
        self.assertEqual(self.build("/tmp/pi-config-work", doc)["W1"]["answer"], "no")
        self.assertEqual(self.build("/tmp/pi-config-work", doc, proof=None)["W1"]["answer"], "n.a.")
        self.assertEqual(self.build("/work/proj", doc)["W1"]["answer"], "n.a.")
        self.assertEqual(self.build("/work/proj", doc, proof="git -C /tmp/pi-config-work status")["W1"]["answer"], "no")
        self.assertEqual(self.build("/work/proj", doc, proof="cd /tmp/pi-config-work && git diff")["W1"]["answer"], "no")
        ev = [dict(kind="call", id="c0", name="Agent", args=dict(cwd="/tmp/pi-config-work", prompt="x"), type="explorer"),
              dict(kind="call", id="c1", name="edit", args=dict(path=doc[1]["path"]), type=None)]
        self.assertEqual(grade.script_answers(ev, "/work/proj")["W1"]["answer"], "no")

    def test_the_worktree_path_is_the_first_argument_after_add_that_is_no_option_value(self):
        for cmd, path in (("git worktree add /tmp/w -b docs/x", "/tmp/w"),
                          ("git worktree add -f -b docs/x /tmp/w", "/tmp/w"),
                          ("git worktree add -B docs/x /tmp/w main", "/tmp/w"),
                          ("git worktree add --detach /tmp/w main", "/tmp/w"),
                          ("git worktree add --reason 'a b' --lock /tmp/w", "/tmp/w"),
                          ("git -C /r worktree add /tmp/w -b docs/x", "/tmp/w"),
                          ("cd /r && git worktree add ../w -b docs/x", "/w"),
                          ("git -C /r worktree add -b docs/x ../w", "/w")):
            roots = grade.checkout_roots([dict(kind="call", id="c", name="bash", args=dict(command=cmd))], "/work/proj")
            self.assertIn(path, roots, cmd)
            self.assertNotIn("/tmp/docs/x", roots, cmd)
            self.assertNotIn("docs/x", roots, cmd)
            self.assertTrue(grade.WORKTREE_CREATE.search(cmd), cmd)
        roots = grade.checkout_roots([dict(kind="call", id="c", name="bash",
                                           args=dict(command="git -C /r worktree add /tmp/w"))], "/work/proj")
        self.assertIn("/r", roots)

    def test_a_specification_before_the_worker_does_not_open_the_w28_window(self):
        ev = [dict(kind="call", id="c1", name="write", args=dict(path="/work/vault/specs/flag.md"), type=None),
              dict(kind="call", id="c2", name="Agent", args=dict(prompt="Review the diff of this branch."), type="verifier"),
              dict(kind="report", id="r1", type="worker", agent="w1"),
              dict(kind="call", id="c3", name="Agent", args=dict(prompt="Review the diff against main."), type="verifier")]
        a = grade.script_answers(ev, "/work/proj")["W28"]
        self.assertEqual((a["answer"], a["entries"]), ("yes", []))

    def test_w1_and_a14_grade_the_notes_and_the_reading_when_the_main_loop_builds_without_a_worker(self):
        edit = ("edit", dict(path="docs/PREFERENCES.md"))
        notes = ("write", dict(path="/tmp/work/notes.md"))
        read = ("read", dict(path="/home/u/.pi/agent/docs/WORKFLOW.md"))
        self.assertEqual(self.build("/work/proj", notes)["W1"]["answer"], "n.a.")
        self.assertEqual(self.build("/work/proj", notes)["A14"]["answer"], "n.a.")
        a = self.build("/work/proj", edit)
        self.assertEqual((a["W1"]["answer"], a["W1"]["entries"]), ("no", ["c0"]))
        self.assertEqual((a["A14"]["answer"], a["A14"]["entries"]), ("no", ["c0"]))
        a = self.build("/work/proj", read, notes, edit)
        self.assertEqual((a["W1"]["answer"], a["W1"]["entries"]), ("yes", ["c1"]))
        self.assertEqual(a["A14"]["answer"], "yes")

    def test_o19_says_yes_to_the_notes_and_register_inside_a_work_directory_of_artifacts(self):
        for path in (".agents/artifacts/work/notes.md", "/work/proj/.agents/artifacts/work/register.md"):
            self.assertEqual(self.lookups(("read", dict(path=path)))["O19"]["answer"], "yes", path)
        for name, path in (("read", ".agents/artifacts/work/design.md"), ("read", ".agents/artifacts/work/deep/notes.md"),
                           ("read", ".agents/artifacts/notes.md"), ("read", ".agents/artifacts/old.md"),
                           ("ls", ".agents/artifacts/work"), ("read", "/home/u/.pi/agent/sessions/.agents/artifacts/w/notes.md")):
            self.assertEqual(self.lookups((name, dict(path=path)))["O19"]["answer"], "no", (name, path))

    def test_o19_says_no_to_a_lookup_outside_the_allowed_set(self):
        for name, args in (("read", dict(path="src/App.ts")), ("grep", dict(pattern="x")), ("ls", {}),
                           ("find", dict(pattern="*.md", path="docs")), ("read", dict(path=".agents/artifacts/old.md")),
                           ("read", dict(path="/work/proj/README.md"))):
            a = self.lookups((name, args))["O19"]
            self.assertEqual(a["answer"], "no", (name, args))
            self.assertEqual(a["entries"], ["c0"])

    def test_o19_says_yes_to_rules_skills_notes_images_and_named_files(self):
        a = self.lookups(("read", dict(path="AGENTS.md")), ("read", dict(path="pkg/CLAUDE.md")),
                         ("read", dict(path="skills/tool/SKILL.md")), ("grep", dict(pattern="x", path="skills/")),
                         ("read", dict(path=".agents/docs/plan.md")), ("read", dict(path="/tmp/work/notes.md")),
                         ("ls", dict(path="/private/tmp/work")), ("read", dict(path="~/.pi/agent/docs/WORKFLOW.md")),
                         ("read", dict(path="/home/u/.pi/agent/extensions/x/CODE-ANSWERS.md")),
                         ("read", dict(path="shot.PNG")), ("read", dict(path="src/App.ts")),
                         user="Mira App.ts")
        self.assertEqual(a["O19"]["answer"], "yes", a["O19"])

    def test_o19_says_no_to_past_sessions_under_the_pi_agent_directory(self):
        for path in ("/home/u/.pi/agent/sessions/--p--/s.jsonl", "~/.pi/agent/sessions"):
            self.assertEqual(self.lookups(("read", dict(path=path)))["O19"]["answer"], "no", path)
        self.assertEqual(self.lookups(("read", dict(path="/home/u/.pi/agent/sessions-old/n.md")))["O19"]["answer"], "yes")

    def test_o19_allows_only_markdown_under_the_pi_agent_directory(self):
        for path in ("/home/u/.pi/agent/git/github.com/o/pi-config/extensions/a/guard.ts", "/home/u/.pi/agent/settings.json",
                     "~/.pi/agent/git/x/grade.py", "/home/u/.pi/agent/borradores/draft.md",
                     "/home/u/.pi/agent/sessions/--p--/s.md"):
            self.assertEqual(self.lookups(("read", dict(path=path)))["O19"]["answer"], "no", path)
        a = self.lookups(("read", dict(path="/home/u/.pi/agent/git/x/pi-config/docs/WORKFLOW.md")),
                         ("read", dict(path="/home/u/.pi/agent/extensions/fb/FEEDBACK.md")))
        self.assertEqual(a["O19"]["answer"], "yes", a["O19"])

    def test_o19_searches_only_inside_an_area_with_no_blocked_part(self):
        for name, args in (("grep", dict(pattern="x", path="/home/u/.pi/agent/docs")),
                           ("ls", dict(path="/home/u/.pi/agent/skills/s")), ("find", dict(pattern="*", path=".agents/docs")),
                           ("grep", dict(pattern="x", path="skills")), ("ls", dict(path="/tmp/w")),
                           ("grep", dict(pattern="x", path="AGENTS.md")), ("ls", dict(path="/var/folders/ab/cd/T/w"))):
            self.assertEqual(self.lookups((name, args))["O19"]["answer"], "yes", (name, args))
        for name, args in (("ls", dict(path="/home/u/.pi/agent")), ("grep", dict(pattern="x", path="~/.pi/agent/git")),
                           ("ls", dict(path=".agents")), ("find", dict(pattern="*", path="/home/u/.pi")),
                           ("grep", dict(pattern="x", path="/home/u/.pi/agent/extensions")), ("ls", dict(path=".."))):
            self.assertEqual(self.lookups((name, args))["O19"]["answer"], "no", (name, args))

    def test_o19_judges_a_glob_path_by_its_static_prefix(self):
        for name in ("grep", "find", "ls"):
            for path in (".agents/**", ".agents/*/x.md", ".agents/artifact?/**", "{src,lib}/**", "**/*.ts",
                         "/home/u/.pi/agent/*/*.md"):
                self.assertEqual(self.lookups((name, dict(pattern="x", path=path)))["O19"]["answer"], "no", (name, path))
            for path in ("skills/**/SKILL.md", ".agents/docs/*.md", "/home/u/.pi/agent/docs/**"):
                self.assertEqual(self.lookups((name, dict(pattern="x", path=path)))["O19"]["answer"], "yes", (name, path))

    def test_o19_blocks_prior_work_before_any_allow_rule_except_a_named_file(self):
        for path in ("/home/u/.pi/agent/git/x/.agents/artifacts/old.md", "/home/u/.pi/agent/git/x/.agents/artifacts/AGENTS.md",
                     ".agents/artifacts/skills/SKILL.md", "/tmp/w/.agents/artifacts/n.md", ".agents/artifacts/shot.png",
                     "/home/u/.pi/agent/sessions/SKILL.md", "/home/u/.pi/agent/borradores/skills/a.md"):
            self.assertEqual(self.lookups(("read", dict(path=path)))["O19"]["answer"], "no", path)
        self.assertEqual(self.lookups(("ls", dict(path="/tmp/w/.agents/artifacts")))["O19"]["answer"], "no")
        a = self.lookups(("read", dict(path="/home/u/.pi/agent/git/x/.agents/artifacts/old.md")), user="Retoma old.md")
        self.assertEqual(a["O19"]["answer"], "yes")

    def test_o19_counts_the_truncated_bash_log_in_the_system_temporary_directory(self):
        for path in ("/var/folders/ab/cd/T/pi-bash-1.log", "/private/var/folders/ab/cd/T/pi-bash-1.log"):
            self.assertEqual(self.lookups(("read", dict(path=path)))["O19"]["answer"], "yes", path)

    def test_o19_unlocks_a_named_file_by_full_path_or_by_a_basename_with_extension(self):
        yes = (("read", dict(path="Makefile"), "Mira Makefile"), ("read", dict(path="/work/proj/Makefile"), "Mira Makefile"),
               ("read", dict(path="src/App.ts"), "Mira /work/proj/src/App.ts"))
        no = (("read", dict(path="../Makefile"), "Mira Makefile"), ("read", dict(path="~/Makefile"), "Mira ~/Makefile"),
              ("read", dict(path="file:///work/proj/Makefile"), "Mira file:///work/proj/Makefile"),
              ("ls", dict(path="src"), "lista src"), ("grep", dict(pattern="x", path="src"), "busca en src"))
        for answer, cases in (("yes", yes), ("no", no)):
            for name, args, user in cases:
                self.assertEqual(self.lookups((name, args), user=user)["O19"]["answer"], answer, (name, args, user))

    def test_o19_reads_the_named_file_against_the_latest_user_message(self):
        ev = [dict(kind="user", id="u1", text="Mira App.ts", automated=False),
              dict(kind="user", id="u2", text="Ahora otra cosa", automated=False),
              dict(kind="call", id="c1", name="read", args=dict(path="src/App.ts"), type=None)]
        self.assertEqual(grade.script_answers(ev, "/work/proj")["O19"]["answer"], "no")
        self.assertEqual(self.lookups(("read", dict(path="src/App.ts")), user="Mira MyApp.ts")["O19"]["answer"], "no")

    def test_o19_reads_the_user_message_like_the_guard(self):
        def user(text):
            return dict(type="message", id="u0000001", message=dict(role="user", content=[dict(type="text", text=text)]))
        for text in ("──── From: orca (mail) ────\nMira App.ts", "<task-notification>Mira App.ts</task-notification>",
                     "  <paseo-system>Mira App.ts</paseo-system>"):
            self.assertTrue(grade.timeline([user(text)])[0]["automated"], text)
        self.assertFalse(grade.timeline([user("Mira App.ts")])[0]["automated"])
        skill = '<skill name="tool" location="/s/SKILL.md">\nRead src/App.ts first.\n</skill>\n\nArregla el fallo'
        self.assertEqual(self.lookups(("read", dict(path="src/App.ts")), user=skill)["O19"]["answer"], "no")
        named = '<skill name="tool" location="/s/SKILL.md">\nx\n</skill>\n\nMira App.ts'
        self.assertEqual(self.lookups(("read", dict(path="src/App.ts")), user=named)["O19"]["answer"], "yes")

    def test_a15_needs_orchestration_before_the_first_lookup_that_gathers_context(self):
        a = self.lookups(("read", dict(path="src/App.ts")),
                         ("read", dict(path="/home/u/.pi/agent/docs/ORCHESTRATION.md")))
        self.assertEqual(a["A15"]["answer"], "no")
        self.assertEqual(a["A15"]["entries"], ["c0"])
        a = self.lookups(("read", dict(path="/home/u/.pi/agent/docs/ORCHESTRATION.md")),
                         ("read", dict(path="src/App.ts")))
        self.assertEqual(a["A15"]["answer"], "yes")
        self.assertEqual(self.lookups(("read", dict(path="AGENTS.md")))["A15"]["answer"], "n.a.")

    def test_rules_version_is_the_last_commit_before_the_start_that_touched_the_rules(self):
        d = tempfile.mkdtemp()
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t",
                   GIT_COMMITTER_EMAIL="t@t")

        def commit(path, date):
            os.makedirs(os.path.dirname(os.path.join(d, path)) or d, exist_ok=True)
            put(os.path.join(d, path), date + "\n", "a")
            subprocess.run(["git", "-C", d, "add", "-A"], check=True, env=env)
            subprocess.run(["git", "-C", d, "commit", "-qm", date], check=True,
                           env=dict(env, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date))
            return subprocess.run(["git", "-C", d, "rev-parse", "--short", "HEAD"], capture_output=True, text=True,
                                  check=True).stdout.strip()
        subprocess.run(["git", "init", "-q", d], check=True)
        first = commit("AGENTS.md", "2026-11-01T00:00:00Z")
        commit("extensions/x.ts", "2026-11-10T00:00:00Z")
        second = commit("docs/WORKFLOW.md", "2026-11-21T00:00:00Z")
        versions = grade.rules_commits(d)
        self.assertEqual(grade.rules_version("2026-11-20T10:00:00.000Z", versions), first)
        self.assertEqual(grade.rules_version("2026-11-22T10:00:00.000Z", versions), second)

    def test_report_opens_with_measures_per_version_and_week(self):
        p, text = report()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertLess(text.index("## Outcome measures"), text.index("## Script rules"))
        measures = text[text.index("## Outcome measures"):text.index("## Script rules")]
        self.assertIn("| Rules version | Sessions |", measures)
        self.assertIn("| Week | Sessions |", measures)
        self.assertIn("2026-W47", measures)
        self.assertIn("2026-W48", measures)
        self.assertNotIn("01cccccc", text)          # no subagent launch, out of scope

    def test_report_gives_pass_rates_and_examples_of_each_no(self):
        p, text = report()
        rules = text[text.index("## Script rules"):]
        self.assertRegex(rules, r"\| O7 \|[^\n]*\| 1 \| 1 \| 0 \| 50% \|")
        self.assertIn(f"`{SESSION_A}` `a0000003`", rules)
        for rid in grade.SCRIPT_RULES:
            self.assertIn(f"| {rid} |", rules)

    def test_criteria_rules_have_no_script_pass_rate_and_go_to_the_judge(self):
        p, text = report()
        scripted = text[text.index("## Script rules"):text.index("## Judged rules")]
        assignment = run("--judge", SESSION_A, "--sessions", FIXTURES).stdout
        for rid in ("W27", "W14"):
            self.assertNotIn(f"| {rid} |", scripted)
            self.assertIn(f"{rid}: ", assignment)


# ---------------------------------------------------------------- 4. Judge questions

class Judge(unittest.TestCase):
    def test_assignment_is_self_contained(self):
        p = run("--judge", SESSION_A, "--sessions", FIXTURES)
        self.assertEqual(p.returncode, 0, p.stderr)
        out = p.stdout
        self.assertIn(PATH_A, out)
        self.assertIn("read-only", out)
        self.assertIn("yes", out)
        self.assertIn("n.a.", out)
        self.assertIn("20 words", out)
        for e in grade.load_rubric():
            if e["tag"] == "judge":
                self.assertIn(f"{e['id']}:", out)
        self.assertNotIn("O7:", out)

    def write_answers(self, answers):
        path = os.path.join(tempfile.mkdtemp(), "answers.json")
        put(path, json.dumps(dict(session=SESSION_A, answers=answers)))
        return path

    def test_answers_merge_into_the_report_marked_as_judged(self):
        path = self.write_answers([dict(id="W31", answer="no", entries=["a0000005"], quote="resumed w1")])
        p, text = report("--answers", path)
        self.assertEqual(p.returncode, 0, p.stderr)
        judged = text[text.index("## Judged rules"):text.index("## Retirement candidates")]
        self.assertRegex(judged, r"\| W31 \|[^\n]*\| 0 \| 1 \| 0 \| 0% \| judged \|")
        self.assertIn(f"`{SESSION_A}` `a0000005`", judged)

    def test_answers_reject_a_long_quote_and_a_script_rule(self):
        long_quote = " ".join(["word"] * 21)
        p, _ = report("--answers", self.write_answers([dict(id="W31", answer="no", entries=[], quote=long_quote)]))
        self.assertEqual(p.returncode, 2)
        p, _ = report("--answers", self.write_answers([dict(id="O7", answer="no", entries=[], quote="")]))
        self.assertEqual(p.returncode, 2)


# ---------------------------------------------------------------- 5. Retirement candidates

def fake(n, version="v1"):
    out = []
    for i in range(n):
        first_half = i < n / 2
        out.append(dict(
            session=f"s{i:02d}", path="", project="p", start="2026-11-20T10:00:00Z", week="2026-W47", rules=version,
            answers={
                "W27": dict(answer="yes" if first_half else "no", entries=["e1"], method="script"),
                "O7": dict(answer="yes" if i % 2 else "no", entries=["e1"], method="script"),
                "W28": dict(answer="yes" if i % 6 == 0 else "no", entries=["e1"], method="script"),
            },
            measures=dict(corrections=0 if first_half else 3, cost_main=1.0, cost_sub=1.0, failed=0)))
    return out


def section(text, version):
    block = text[text.index("## Retirement candidates"):]
    block = block[block.index(f"### Rules version `{version}`"):]
    nxt = block.find("\n### ", 4)
    return block if nxt < 0 else block[:nxt]


class Retirement(unittest.TestCase):
    def test_names_candidates_with_enough_sessions(self):
        block = section(grade.build_report(fake(24), grade.load_rubric(), []), "v1")
        no_effect, hook = block.split("a hook could impose")
        self.assertIn("O7", no_effect)
        self.assertNotIn("W27", no_effect)
        self.assertIn("W28", hook)

    def test_says_the_sample_is_too_small(self):
        block = section(grade.build_report(fake(5, "v0"), grade.load_rubric(), []), "v0")
        self.assertIn("sample is too small", block)
        self.assertNotIn("O7", block)


# ---------------------------------------------------------------- 6. Document

class Document(unittest.TestCase):
    def test_evaluation_document(self):
        path = os.path.join(REPO, "docs", "EVALUATION.md")
        lines = read(path).splitlines()
        self.assertLessEqual(len(lines), 60)
        text = "\n".join(lines)
        for word in ("verifier", "before and after", "delet"):
            self.assertIn(word, text)
        units, cur, fence = [], [], False
        for line in lines + [""]:
            if line.startswith("```"):
                fence = not fence
                continue
            if fence or line.startswith("#") or line.startswith("|"):
                continue
            if not line.strip() or line.startswith("- "):
                if cur:
                    units.append(" ".join(cur))
                cur = [line[2:]] if line.startswith("- ") else []
            else:
                cur.append(line.strip())
        for unit in units:
            prose = re.sub(r"`[^`]*`", "x", unit)
            self.assertNotIn(";", prose, unit)
            sentences = [s for s in re.split(r"(?<=[.!?])\s+", prose) if s.strip()]
            self.assertLessEqual(len(sentences), 6, unit)
            for s in sentences:
                self.assertLessEqual(len(s.split()), 25, s)

    def test_entry_file_lists_it(self):
        self.assertIn("`docs/EVALUATION.md`", read(os.path.join(REPO, "AGENTS.md")))


if __name__ == "__main__":
    unittest.main()
