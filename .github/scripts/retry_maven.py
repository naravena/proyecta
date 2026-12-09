"""Retry only positively identified transient Maven download failures."""
import re
import subprocess
import sys
import time


def transient_download(output):
    # Inspect one failure block, not unrelated occurrences elsewhere in a build.
    blocks = re.split(r"(?=Could not (?:GET|HEAD|get resource|resolve))", output)
    for block in blocks:
        if re.search(r"https://(?:repo\.maven\.apache\.org/maven2|repo1\.maven\.org/maven2)/", block):
            if re.search(r"(?:status code|HTTP(?:/\d(?:\.\d)?)?)[: ]+(?:429|502|503|504)\b", block, re.I):
                return True
    return False


def run(command, execute=subprocess.run, sleep=time.sleep):
    for attempt in range(3):
        result = execute(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        print(result.stdout, end="", flush=True)
        if result.returncode == 0 or attempt == 2 or not transient_download(result.stdout):
            return result.returncode
        delay = 30 * (attempt + 1)
        print(f"Maven download transient failure; retry {attempt + 1}/2 in {delay}s", flush=True)
        sleep(delay)
    raise AssertionError("unreachable")


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
