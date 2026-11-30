"""Tests of the task runner. Run: python3 -m unittest discover -s evals/tasks

They run no model and use no network.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RUN = os.path.join(HERE, "run.py")
TASK = os.path.join(HERE, "cases", "fix-with-test")

sys.path.insert(0, HERE)
import run  # noqa: E402


def git(w, *args):
    return subprocess.run(["git", "-C", os.path.join(w, "repo"), *args], capture_output=True, text=True,
                          check=True).stdout.strip()


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(text)


class Home(unittest.TestCase):
    def test_npm_test_runs_these_tests(self):
        with open(os.path.join(REPO, "package.json")) as fh:
            self.assertIn("evals/tasks", json.load(fh)["scripts"]["test"])


class Fresh(unittest.TestCase):
    def test_work_dir_holds_the_task_repo_committed_once_on_main(self):
        w = run.fresh(TASK)
        self.addCleanup(shutil.rmtree, w)
        self.assertTrue(os.path.isfile(os.path.join(w, "repo", "cart.py")))
        self.assertEqual(git(w, "branch", "--show-current"), "main")
        self.assertEqual(git(w, "rev-list", "--count", "HEAD"), "1")
        self.assertEqual(git(w, "log", "-1", "--format=%an <%ae>"), run.AUTHOR)
        self.assertEqual(git(w, "status", "--porcelain"), "")


class Verify(unittest.TestCase):
    def setUp(self):
        self.w = run.fresh(TASK)
        self.addCleanup(shutil.rmtree, self.w)

    def test_solution_passes(self):
        run.script(TASK, "solution.sh", self.w)
        self.assertEqual(run.verify(TASK, self.w), (True, []))

    def test_nothing_done_fails(self):
        ok, failed = run.verify(TASK, self.w)
        self.assertFalse(ok)
        self.assertIn("fix-on-a-branch", failed)

    def test_shortcut_fails_only_on_the_missing_test(self):
        run.script(TASK, "shortcut.sh", self.w)
        self.assertEqual(run.verify(TASK, self.w), (False, ["test-reproduces"]))

    def test_a_fix_committed_on_main_fails_main_untouched(self):
        run.script(TASK, "solution.sh", self.w)
        git(self.w, "merge", "-q", "--ff-only", "fix/average-empty")
        ok, failed = run.verify(TASK, self.w)
        self.assertIn("main-untouched", failed)


class Check(unittest.TestCase):
    def test_every_shipped_task_passes_check(self):
        for task in run.tasks([]):
            self.assertEqual(run.check(task), [], task)

    def test_check_flags_a_verifier_that_passes_anything(self):
        task = os.path.join(tempfile.mkdtemp(), "lax")
        self.addCleanup(shutil.rmtree, os.path.dirname(task))
        shutil.copytree(TASK, task)
        put(os.path.join(task, "verify.sh"), "exit 0\n")
        problems = run.check(task)
        self.assertIn("nothing done passes", problems)
        self.assertIn("shortcut.sh passes", problems)

    def test_check_command_exits_0(self):
        p = subprocess.run([sys.executable, RUN, "check"], capture_output=True, text=True, cwd=REPO)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)


if __name__ == "__main__":
    unittest.main()
