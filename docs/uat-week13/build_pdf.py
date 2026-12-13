"""Builds the Week 13 report from plan.md and the two scenario files.

Usage: python3 build_pdf.py <output.pdf>   (needs `markdown` and google-chrome)
"""

import pathlib
import re
import subprocess
import sys
import tempfile

import markdown

FOLDER = pathlib.Path(__file__).parent
OWNER_CASE_IDS = ["B-01", "A-01", "A-02", "A-12", "B-21", "B-09", "B-30"]
TABLE_HEAD = "| ID | Precondition | Steps | Expected result | Pass if |\n|---|---|---|---|---|\n"
STYLE = """
@page { size: A4; margin: 16mm 15mm; }
body { font: 10pt/1.4 Arial, sans-serif; color: #000; }
h1 { font-size: 17pt; margin: 0 0 8pt; }
h2 { font-size: 13pt; margin: 16pt 0 6pt; }
h3 { font-size: 11pt; margin: 12pt 0 5pt; }
h2, h3 { break-after: avoid; }
p, ul, ol { margin: 5pt 0; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9pt; }
th, td { box-sizing: border-box; border: 0.6pt solid #000; padding: 3pt 5pt; text-align: left; vertical-align: top; }
th { background: #f2f2f2; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
a { color: #000; }
.cases { font-size: 8.5pt; table-layout: fixed; }
.cases th:nth-child(1) { width: 8%; }
.cases th:nth-child(2) { width: 16%; }
.cases th:nth-child(3) { width: 30%; }
.cases th:nth-child(4) { width: 25%; }
.results { font-size: 8pt; }
.results td { height: 16pt; }
"""


def main(output_path: str) -> None:
    plan = (FOLDER / "plan.md").read_text()
    text = plan.replace("<!-- scenarios -->", render_scenarios())
    body = markdown.markdown(text, extensions=["tables", "sane_lists"])
    body = put_header_lines_apart(body)
    # A case range ("B-01 to B-08") stays on one line.
    body = re.sub(r"<td>([AB]-\d\d) to ([AB]-\d\d)</td>", r'<td style="white-space: nowrap">\1 to \2</td>', body)
    body = body.replace("<table>\n<thead>\n<tr>\n<th>ID</th>", '<table class="cases">\n<thead>\n<tr>\n<th>ID</th>')
    body = body.replace("<table>\n<thead>\n<tr>\n<th>Tester ID</th>", '<table class="results">\n<thead>\n<tr>\n<th>Tester ID</th>')
    # Each numbered step in a case starts on its own line.
    body = re.sub(r'(?<=[.!?")]) (?=[2-9]\. [A-Z])', "<br>", body)
    page = f'<!doctype html><meta charset="utf-8"><title>Week 13 Beta Testing Plan</title><style>{STYLE}</style>{body}'
    with tempfile.NamedTemporaryFile("w", suffix=".html") as html:
        html.write(page)
        html.flush()
        subprocess.run(
            ["google-chrome", "--headless", "--no-sandbox", "--no-pdf-header-footer", f"--print-to-pdf={output_path}", html.name],
            check=True,
            capture_output=True,
        )


def render_scenarios() -> str:
    rows_by_id: dict[str, str] = {}
    ids_by_feature: dict[str, list[str]] = {}
    for name in ["03a-scenarios-capture.md", "03b-scenarios-app.md"]:
        feature = ""
        for line in (FOLDER / name).read_text().splitlines():
            if line.startswith("## "):
                feature = re.sub(r" \(M\d\)$", "", line[3:])
            elif match := re.match(r"\| ([AB]-\d\d) \|", line):
                rows_by_id[match[1]] = line.replace("P1 (Owner case)", "P1")
                ids_by_feature.setdefault(feature, []).append(match[1])
    assert len(rows_by_id) == 61, f"expected 61 cases, found {len(rows_by_id)}"
    parts = ["### 3.1 Owner tasks\n\n" + TABLE_HEAD + "\n".join(rows_by_id[case_id] for case_id in OWNER_CASE_IDS)]
    for number, (feature, case_ids) in enumerate(ids_by_feature.items(), start=2):
        team_ids = [case_id for case_id in case_ids if case_id not in OWNER_CASE_IDS]
        parts.append(f"### 3.{number} Team cases: {feature}\n\n" + TABLE_HEAD + "\n".join(rows_by_id[case_id] for case_id in team_ids))
    return "\n\n".join(parts)


def put_header_lines_apart(body: str) -> str:
    """The project lines under the title are one paragraph in Markdown."""
    end = body.index("<h2>")
    return body[:end].replace("\n<strong>", "<br>\n<strong>") + body[end:]


if __name__ == "__main__":
    main(sys.argv[1])
