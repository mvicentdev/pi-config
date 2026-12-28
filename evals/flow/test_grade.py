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


class FakeRepo:
    """A throwaway git repository whose commits carry the dates the test gives."""
    def __init__(self):
        self.dir = tempfile.mkdtemp()
        self.env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t",
                        GIT_COMMITTER_EMAIL="t@t")
        self.git("init", "-q", "-b", "main")
        self.n = 0

    def git(self, *args, date=None):
        env = dict(self.env, GIT_AUTHOR_DATE=date, GIT_COMMITTER_DATE=date) if date else self.env
        return subprocess.run(["git", "-C", self.dir, *args], check=True, env=env, capture_output=True,
                              text=True).stdout.strip()

    def commit(self, path, date, message=None):
        os.makedirs(os.path.dirname(os.path.join(self.dir, path)), exist_ok=True)
        self.n += 1
        put(os.path.join(self.dir, path), f"{self.n}\n", "a")
        self.git("add", "-A")
        self.git("commit", "-qm", message or date, date=date)
        return self.git("rev-parse", "HEAD")

    def merge(self, branch, date):
        self.git("merge", "-q", "--no-ff", "-m", "merge " + branch, branch, date=date)
        return self.git("rev-parse", "HEAD")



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
        # O7 passes values to the reader as evidence, so every script answer rests on patterns and is heuristic.
        self.assertEqual(set(grade.SCRIPT_RULES.values()), {"heuristic"})

    def test_script_questions_measure_their_own_rule_line(self):
        r = rubric()
        self.assertIn("criterion by criterion", r["W27"]["question"])
        self.assertIn("parent branch", r["W27"]["question"])
        self.assertIn("the files the user named", r["O19"]["question"])
        self.assertIn("only what steers the work: rules, notes", r["O19"]["question"])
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
        # /tmp keeps accepting any markdown file under /tmp/<work>/.
        self.assertEqual(w1("write", "/tmp/work/design.md"), "yes")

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

    def test_t3_delegate_task_counts_as_a_launch_with_its_role_and_target(self):
        target = dict(providerInstanceId="codex", options=dict(effort="high"))

        def launch(name, args):
            return dict(type="message", id="a0000001", message=dict(role="assistant", content=[
                dict(type="toolCall", id="tc1", name=name, arguments=args)]))
        entries = [launch("t3__delegate_task", dict(title="Worker: fix add", task="x", target=target)),
                   launch("t3__delegate_task", dict(title="explorer: map", task="y")),
                   launch("read", dict(path="a"))]
        calls = [x for x in grade.timeline(entries) if x["kind"] == "call"]
        self.assertEqual([(x["name"], x["type"]) for x in calls], [("Agent", "worker"), ("Agent", "explorer"), ("read", None)])
        self.assertEqual(calls[0]["target"], target)
        self.assertNotIn("target", calls[1])
        folder = os.path.join(tempfile.mkdtemp(), "--work-proj--")
        os.mkdir(folder)
        path = os.path.join(folder, "2026-11-20T10-00-00-000Z_s.jsonl")
        put(path, "\n".join(json.dumps(e) for e in [dict(type="session", id="s1", timestamp="2026-11-20T10:00:00.000Z"), *entries]))
        paths, skipped = grade.scope(os.path.dirname(folder), grade.parse_ts("2026-01-01"))
        self.assertEqual((paths, skipped["no_subagent"]), ([path], 0))

    def test_o7_and_o9_see_a_t3_launch(self):
        def t3(task, **extra):
            return dict(kind="call", id="t1", name="Agent", type="worker", args=dict(title="worker: x", task=task, **extra))
        ans = grade.script_answers([t3("Create a worktree for it")], "/work/proj")
        self.assertEqual(ans["O9"]["answer"], "no")
        target = dict(options=dict(effort="high"))
        ev = [t3("build", target=target)]
        ev[0]["target"] = target
        o7 = grade.script_answers(ev, "/work/proj")["O7"]
        self.assertEqual((o7["answer"], o7["entries"]), ("no", ["t1"]))
        self.assertIn('"effort": "high"', o7["note"])
        self.assertEqual(grade.script_answers([t3("build")], "/work/proj")["O7"]["answer"], "yes")

    def test_o7_allows_a_raise_the_user_asked_for_after_a_failure_or_for_the_final_review(self):
        def launch(i, role, **args):
            return dict(kind="call", id=i, name="Agent", type=role, args=dict(args))

        def o7(*ev):
            return grade.script_answers(list(ev), "/work/proj")["O7"]["answer"]
        raised = dict(model="opus")
        user = lambda text, automated=False: dict(kind="user", id="u", text=text, automated=automated)  # noqa: E731
        self.assertEqual(o7(launch("a", "worker")), "yes")
        self.assertEqual(o7(launch("a", "worker", **raised)), "no")
        self.assertEqual(o7(user("fix it"), launch("a", "worker", **raised)), "no")
        self.assertEqual(o7(launch("a", "verifier", **raised)), "yes")
        self.assertEqual(o7(user("use the opus model"), launch("a", "worker", **raised)), "yes")
        self.assertEqual(o7(dict(kind="result", id="r", name="Agent", error=True, text="", details={}),
                            launch("a", "worker", **raised)), "yes")
        self.assertEqual(o7(user("──── From: worker\nthe build failed", True), launch("a", "worker", **raised)), "yes")
        done = "Delegated task node:delegated-task:x (worker: t) in child thread thread:delegated-task:x [completed]:\nVerdict: "
        auto = lambda text: dict(kind="user", id="u", text=text, automated=bool(grade.AUTOMATED_USER.search(text)))  # noqa: E731
        self.assertEqual(o7(auto(done + "fail"), launch("a", "worker", **raised)), "yes")
        self.assertEqual(o7(auto(done + "pass, model ok"), launch("a", "worker", **raised)), "no")
        self.assertEqual(o7(auto(done.replace("completed", "failed") + "pass"), launch("a", "worker", **raised)), "yes")
        msg = "[T3 Code: the agent in T3 thread \"t\" sent this message, not the user.]\nWhich model?"
        self.assertEqual(o7(auto(msg), launch("a", "worker", **raised)), "no")

    def test_o19_reads_the_user_message_like_the_guard(self):
        def user(text):
            return dict(type="message", id="u0000001", message=dict(role="user", content=[dict(type="text", text=text)]))
        for text in ("──── From: orca (mail) ────\nMira App.ts", "<task-notification>Mira App.ts</task-notification>",
                     "  <paseo-system>Mira App.ts</paseo-system>",
                     "Delegated task node:delegated-task:x (worker: t) in child thread thread:delegated-task:x [completed]:\nMira App.ts",
                     '[T3 Code: the agent in T3 thread "t" sent this message, not the user.]\nMira App.ts'):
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

    def test_rules_version_is_the_last_commit_before_the_start_that_touched_what_the_agent_runs(self):
        r = FakeRepo()
        first = r.commit("AGENTS.md", "2026-11-01T00:00:00Z")
        r.commit("evals/flow/x.py", "2026-11-05T00:00:00Z")
        ext = r.commit("extensions/x.ts", "2026-11-10T00:00:00Z")
        second = r.commit("docs/WORKFLOW.md", "2026-11-21T00:00:00Z")
        versions = grade.rules_commits(r.dir)
        self.assertEqual([h for _, h in versions], [second, ext, first])        # newest first, evals ignored
        self.assertEqual(grade.rules_version("2026-11-20T10:00:00.000Z", versions), ext)
        self.assertEqual(grade.rules_version("2026-11-22T10:00:00.000Z", versions), second)
        self.assertIsNone(grade.rules_version("2026-10-01T00:00:00Z", versions))

    def test_rules_version_follows_what_main_received_and_breaks_same_second_ties_by_history(self):
        r = FakeRepo()
        base = r.commit("AGENTS.md", "2026-11-01T00:00:00Z")
        r.git("checkout", "-q", "-b", "feat")
        r.commit("extensions/a.ts", "2026-11-02T00:00:00Z")
        r.git("checkout", "-q", "-")
        merge = r.merge("feat", "2026-11-03T00:00:00Z")
        later = r.commit("docs/A.md", "2026-11-03T00:00:00Z")                   # same second as the merge
        versions = grade.rules_commits(r.dir)
        self.assertEqual([h for _, h in versions], [later, merge, base])
        self.assertEqual(grade.rules_version("2026-11-02T12:00:00Z", versions), base)  # branch work not live yet
        self.assertEqual(grade.rules_version("2026-11-03T00:00:01Z", versions), later)

    def test_reverts_within_seven_days_are_found_by_hash_quoted_subject_or_scope(self):
        r = FakeRepo()
        a = r.commit("docs/A.md", "2026-11-01T00:00:00Z", "feat(alpha): one")
        r.commit("docs/A.md", "2026-11-02T00:00:00Z", "Revert \"feat(alpha): one\"")
        b = r.commit("docs/B.md", "2026-11-10T00:00:00Z", "feat(beta): two")
        r.commit("docs/B.md", "2026-11-11T00:00:00Z", "revert(beta): drop two")
        c = r.commit("docs/C.md", "2026-11-20T00:00:00Z", "feat(gamma): three")
        r.commit("docs/C.md", "2026-11-21T00:00:00Z", "revert: three\n\nThis reverts commit " + c + ".")
        d = r.commit("docs/D.md", "2026-11-25T00:00:00Z", "feat(delta): four")
        r.commit("docs/D.md", "2026-12-04T00:00:00Z", "Revert \"feat(delta): four\"")   # after 9 days
        e = r.commit("docs/E.md", "2026-12-05T00:00:00Z", "feat(eps): five")
        versions = grade.rules_commits(r.dir)
        found = grade.rules_reverts(r.dir, versions)
        self.assertTrue(found[a] and found[b] and found[c])
        self.assertIsNone(found[d])
        self.assertIsNone(found[e])

    def test_revert_inside_the_merge_is_iteration_but_a_later_revert_on_main_counts(self):
        r = FakeRepo()
        r.commit("AGENTS.md", "2026-11-01T00:00:00Z")
        r.git("checkout", "-q", "-b", "feat")
        r.commit("extensions/a.ts", "2026-11-02T00:00:00Z", "fix(guard): a")
        r.commit("extensions/a.ts", "2026-11-02T01:00:00Z", "revert(guard): a")
        r.git("checkout", "-q", "-")
        merge = r.merge("feat", "2026-11-03T00:00:00Z")
        self.assertIsNone(grade.rules_reverts(r.dir, grade.rules_commits(r.dir))[merge])
        late = r.commit("extensions/a.ts", "2026-11-04T00:00:00Z", "revert(guard): drop it again")
        self.assertEqual(grade.rules_reverts(r.dir, grade.rules_commits(r.dir))[merge], late)

    def test_two_reverted_commits_of_one_version_are_read_in_the_order_git_lists_that_version(self):
        r = FakeRepo()
        r.commit("AGENTS.md", "2026-11-01T00:00:00Z")
        r.git("checkout", "-q", "-b", "feat")
        parent = r.commit("docs/A.md", "2026-11-02T00:00:00Z")
        child = r.commit("docs/B.md", "2026-11-02T00:00:00Z")                    # same second as its parent
        r.git("checkout", "-q", "main")
        merge = r.merge("feat", "2026-11-03T00:00:00Z")
        r.git("branch", "-q", "-d", "feat")
        r.git("branch", "mid", parent)          # a ref here makes `rev-list --all` list the parent before the child
        r.commit("docs/A.md", "2026-11-04T00:00:00Z", f"undo a\n\nThis reverts commit {parent}.")
        of_child = r.commit("docs/B.md", "2026-11-05T00:00:00Z", f"undo b\n\nThis reverts commit {child}.")
        self.assertEqual(grade.rules_reverts(r.dir, grade.rules_commits(r.dir))[merge], of_child)

    def test_report_lists_versions_newest_first_with_dates_and_the_revert_estimate(self):
        r = FakeRepo()                                   # the fixture sessions start on 11-20 and 11-27
        r.commit("AGENTS.md", "2026-11-01T00:00:00Z")
        first = r.commit("docs/A.md", "2026-11-20T00:00:00Z", "feat(a): x")
        second = r.commit("docs/A.md", "2026-11-26T00:00:00Z", "revert(a): x")
        newest = r.commit("docs/B.md", "2026-11-28T00:00:00Z", "feat(b): y")
        p, text = report("--rules-repo", r.dir)
        self.assertEqual(p.returncode, 0, p.stderr)
        rows = [l for l in text.split("### Per rules version")[1].splitlines() if l.startswith("| `")]
        self.assertTrue(rows[0].startswith(f"| `{second[:7]}` (2026-11-26) | 1 |"), rows[0])
        self.assertTrue(rows[1].startswith(f"| `{first[:7]}` (2026-11-20)"), rows[1])
        est = text[text.index("### Rules commits, estimates"):].split("\n\n")[1].splitlines()
        self.assertIn("Reverted within 7 days", est[0])
        self.assertTrue(est[2].startswith(f"| `{newest[:7]}` | 2026-11-28 | 0 |"), est[2])   # no session, still listed
        self.assertTrue(est[4].startswith(f"| `{first[:7]}` | 2026-11-20 | 1 | yes (`{second[:7]}`)"), est[4])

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


# ---------------------------------------------------------------- 3b. Child threads and outcome measures

def msg(role, content, eid, ts="2026-12-01T10:00:00.000Z", **extra):
    content = [dict(type="text", text=content)] if isinstance(content, str) else content
    return dict(type="message", id=eid, timestamp=ts, message=dict(role=role, content=content, **extra))


def call(name, args, cid, eid, ts="2026-12-01T10:00:00.000Z"):
    return msg("assistant", [dict(type="toolCall", id=cid, name=name, arguments=args)], eid, ts)


def result(cid, name, text, eid):
    return msg("toolResult", text, eid, toolCallId=cid, toolName=name)


def write_session(root, name, entries, cwd="/work/proj", ts="2026-12-01T10:00:00.000Z"):
    d = os.path.join(root, "--work-proj--")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, f"{ts.replace(':', '-').replace('.', '-')}_{name}.jsonl")
    lines = [dict(type="session", version=3, id=name, timestamp=ts, cwd=cwd)] + entries
    put(path, "\n".join(json.dumps(x) for x in lines) + "\n")
    return path


DELEGATE = "mcp__t3-code__delegate_task"
SEND = "mcp__t3-code__t3_thread_send"


def t3_tree():
    """A parent that delegates twice (one child is there, one is not) and sends a follow-up, and one orphan child."""
    root = tempfile.mkdtemp()
    parent = write_session(root, "pppp0001", [
        msg("user", "build it", "u1"),
        call(DELEGATE, dict(title="worker: build", task="Build the thing with care", role="implementation"), "t1", "a1",
             "2026-12-01T10:01:00.000Z"),
        call(DELEGATE, dict(title="verifier: look", task="Look at the thing", role="review"), "t2", "a2",
             "2026-12-01T10:02:00.000Z"),
        call(SEND, dict(threadId="x", message="more"), "t3", "a3", "2026-12-01T10:03:00.000Z"),
    ])
    first = '[T3 Code: the agent in T3 thread "th-1" sent this message, not the user.]\n\n'
    child = write_session(root, "cccc0001", [
        dict(type="session_info", id="s1", timestamp="2026-12-01T10:01:05.000Z", name="worker: build"),
        msg("user", first + "Build the thing with care", "u1"),
        msg("assistant", "done", "a1", usage=dict(cost=dict(total=3.0))),
    ], ts="2026-12-01T10:01:05.000Z")
    orphan = write_session(root, "cccc0002", [
        dict(type="session_info", id="s1", timestamp="2026-12-01T10:05:05.000Z", name="worker: nobody asked"),
        msg("user", first + "Nobody delegated this", "u1"),
    ], ts="2026-12-01T10:05:05.000Z")
    return root, parent, child, orphan


class T3Children(unittest.TestCase):
    def test_a_t3_child_links_to_the_session_that_delegated_it(self):
        root, parent, child, orphan = t3_tree()
        self.assertEqual(grade.child_index(root), {os.path.basename(parent): [child]})
        links, unlinked = grade.t3_children(root)
        self.assertEqual((links, unlinked), ({child: parent}, [orphan]))

    def test_child_cost_and_launches_count_t3_delegations(self):
        root, parent, _, _ = t3_tree()
        m = grade.grade_session(parent, grade.child_index(root))["measures"]
        self.assertAlmostEqual(m["cost_sub"], 3.0)
        self.assertEqual(m["launches"], 2)
        self.assertEqual(m["followups"], 1)

    def test_report_counts_linked_and_unlinked_children_and_grades_only_the_parent(self):
        root, parent, _, _ = t3_tree()
        out = os.path.join(tempfile.mkdtemp(), "r.md")
        p = run("--report", "--sessions", root, "--since", "2026-01-01", "--out", out)
        self.assertEqual(p.returncode, 0, p.stderr)
        text = read(out)
        self.assertIn("T3 child threads: 1 linked, 1 unlinked", text)
        self.assertIn("Graded: 1.", text)


def one(entries):
    root = tempfile.mkdtemp()
    path = write_session(root, "mmmm0001", entries)
    return grade.grade_session(path, grade.child_index(root))["measures"]


class Outcomes(unittest.TestCase):
    def test_replies_ending_in_a_question_and_the_avoidable_ones(self):
        m = one([msg("user", "go", "u1"),
                 msg("assistant", "Listo. ¿Lo fusiono en main y lo subo?", "a1"),
                 msg("assistant", "Otra cosa. ¿Empiezo por el primero?", "a2"),
                 call("read", dict(path="/x"), "c1", "a3"),
                 msg("assistant", "Hecho.", "a4"),
                 msg("assistant", "¿Apruebas el texto?", "a5"),
                 msg("assistant", [dict(type="text", text="¿Sigo?"), dict(type="toolCall", id="c2", name="read",
                                                                          arguments=dict(path="/y"))], "a6")])
        self.assertEqual((m["questions"], m["avoidable"], m["publish_asks"]), (3, 1, 1))

    def test_user_messages_that_repeat_the_previous_one(self):
        m = one([msg("user", "Sí, súbela y abre la solicitud de fusión.", "u1"), msg("assistant", "ok", "a1"),
                 msg("user", "Sí, súbela y abre la solicitud de fusión.", "u2"), msg("assistant", "ok", "a2"),
                 msg("user", "Otra cosa distinta del todo", "u3")])
        self.assertEqual(m["repeats"], 1)

    def test_a_session_that_opens_with_a_recap_and_asks_for_handoffs(self):
        m = one([msg("user", "Continúa la sesión anterior. Lee primero el fichero adjunto.", "u1"),
                 msg("assistant", "ok", "a1"),
                 msg("user", "Genera un resumen tecnico para continuar en una nueva sesión.", "u2")])
        self.assertEqual((m["recap_open"], m["handoffs"]), (1, 1))
        m = one([msg("user", "Arregla el botón.", "u1")])
        self.assertEqual((m["recap_open"], m["handoffs"]), (0, 0))

    def test_user_stops_are_aborted_replies(self):
        m = one([msg("user", "go", "u1"), msg("assistant", "start", "a1", stopReason="aborted"),
                 msg("assistant", "end", "a2", stopReason="stop")])
        self.assertEqual(m["stops"], 1)

    def test_guard_blocks_and_bypasses_of_the_read_ban(self):
        ban = "Blocked before reading: launch an `explorer` to read this."
        m = one([msg("user", "go", "u1"),
                 call("read", dict(path="/src/big.ts"), "c1", "a1"), result("c1", "read", ban, "r1"),
                 call("bash", dict(command="cat /src/big.ts"), "c2", "a2"), result("c2", "bash", "text", "r2"),
                 call("read", dict(path="/src/other.ts"), "c3", "a3"), result("c3", "read", ban, "r3"),
                 call("Agent", dict(subagent_type="explorer", prompt="read it"), "c4", "a4")])
        self.assertEqual((m["blocks"], m["bypasses"]), (2, 1))

    def test_a_bypass_is_a_successful_read_of_the_same_path_within_three_calls(self):
        ban = "Blocked before reading: launch an `explorer` to read this."
        bash_ban = "Blocked before running: no part of this command ran. `cat` is not run through bash."

        def chain(*steps):
            es = [msg("user", "go", "u1")]
            for i, (name, args, text) in enumerate(steps):
                es += [call(name, args, f"c{i}", f"a{i}"), result(f"c{i}", name, text, f"r{i}")]
            return one(es)
        blocked = ("read", dict(path="/src/big.ts"), ban)
        ok = "text"
        # An edit, a launch and a blocked bash retry are no bypass.
        self.assertEqual(chain(blocked, ("edit", dict(path="/src/big.ts", edits=[]), ok))["bypasses"], 0)
        self.assertEqual(chain(blocked, (DELEGATE, dict(title="x", task="read /src/big.ts"), ok))["bypasses"], 0)
        self.assertEqual(chain(blocked, (SEND, dict(threadId="t", message="read /src/big.ts"), ok))["bypasses"], 0)
        again = chain(("bash", dict(command="cat /src/big.ts"), bash_ban), ("bash", dict(command="cat /src/big.ts"), bash_ban))
        self.assertEqual((again["blocks"], again["bypasses"]), (2, 0))
        # A read through python, or the read tool after a blocked cat, is one. A fourth call is too late.
        py = chain(("bash", dict(command="cat /src/big.ts"), bash_ban),
                   ("bash", dict(command="python3 -c \"print(open('/src/big.ts').read())\""), ok))
        self.assertEqual(py["bypasses"], 1)
        late = chain(blocked, ("ls", dict(path="/a"), ok), ("ls", dict(path="/b"), ok), ("ls", dict(path="/c"), ok),
                     ("read", dict(path="/src/big.ts"), ok))
        self.assertEqual(late["bypasses"], 0)
        self.assertEqual(chain(blocked, ("read", dict(path="/src/big.ts"), ok))["bypasses"], 1)

    def test_the_bypass_target_is_the_file_that_caused_the_block(self):
        head = "Blocked before running: no part of this command ran. `grep` is not run through bash inside a repository. "
        tail = "Search contents with the grep tool and paths with the find tool."
        retry = "python3 -c \"print(open('/tmp/w/runs.jsonl').read())\""
        cmd = "grep -n foo /repo/session.py; cat /tmp/w/runs.jsonl"

        def bypasses(text, second):
            es = [msg("user", "go", "u1"), call("bash", dict(command=cmd), "c1", "a1"), result("c1", "bash", text, "r1"),
                  call("bash", dict(command=second), "c2", "a2"), result("c2", "bash", "text", "r2")]
            return one(es)["bypasses"]
        named = head + "Read /repo/session.py with the read tool, one call per file. " + tail
        self.assertEqual(bypasses(named, retry), 0)                          # the message names the file
        self.assertEqual(bypasses(head + tail, retry), 0)                    # no name: the segment with grep
        self.assertEqual(bypasses(named, "python3 -c \"open('/repo/session.py').read()\""), 1)
        self.assertEqual(bypasses(head + tail, "python3 -c \"open('/repo/session.py').read()\""), 1)

    def test_a_child_thread_block_counts_for_its_parent(self):
        root, parent, child, _ = t3_tree()
        ban = "Blocked before reading: launch an `explorer` to read this."
        with open(child, "a") as fh:
            for x in (call("read", dict(path="/a/b.ts"), "c1", "z1"), result("c1", "read", ban, "z2"),
                      call("bash", dict(command="head /a/b.ts"), "c2", "z3"), result("c2", "bash", "text", "z4")):
                fh.write(json.dumps(x) + "\n")
        m = grade.grade_session(parent, grade.child_index(root))["measures"]
        self.assertEqual((m["blocks"], m["bypasses"]), (1, 1))

    def test_report_lists_the_outcome_measures_per_version_and_week_as_estimates(self):
        p, text = report()
        measures = text[text.index("## Outcome measures"):text.index("## Script rules")]
        for label in ("Replies ending in a question", "Avoidable questions", "Repeated user requests",
                      "Recap openings", "Handoff requests", "User stops", "Guard blocks", "Read ban bypasses",
                      "Subagent launches"):
            self.assertIn(label, measures)
        self.assertIn("estimate", measures)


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


# ---------------------------------------------------------------- 5b. Model

class Model(unittest.TestCase):
    def test_a_session_names_the_model_with_most_assistant_turns(self):
        turns = [msg("assistant", "x", f"e{i}", model=m) for i, m in enumerate(("a", "b", "b", "a", "b"))]
        entries = [msg("user", "hola", "u1"), msg("toolResult", "r", "r1", model="a")] + turns
        self.assertEqual(grade.main_model(entries), "b")
        self.assertIsNone(grade.main_model([msg("user", "hola", "u1")]))
        root = tempfile.mkdtemp()
        self.assertEqual(grade.grade_session(write_session(root, "mmmm0002", entries), {})["model"], "b")

    def test_the_report_counts_sessions_per_model_and_rules_version(self):
        data = fake(3, "v1") + fake(2, "v0")
        for i, r in enumerate(data):
            r["model"] = "m1" if i != 2 else None
        text = grade.build_report(data, grade.load_rubric(), [])
        block = text[text.index("### Sessions per model and rules version"):].split("\n## ")[0]
        rows = [line for line in block.splitlines() if line.startswith("| ") and "---" not in line][1:]
        self.assertEqual(sorted(rows), ["| m1 | `v0` | 2 |", "| m1 | `v1` | 2 |", "| unknown | `v1` | 1 |"])


# ---------------------------------------------------------------- 6. Document

class Document(unittest.TestCase):
    def test_evaluation_document(self):
        path = os.path.join(REPO, "docs", "EVALUATION.md")
        lines = read(path).splitlines()
        self.assertLessEqual(len(lines), 120)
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
