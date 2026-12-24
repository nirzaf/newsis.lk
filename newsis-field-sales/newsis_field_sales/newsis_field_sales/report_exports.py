"""Render the same authorised rows for the dashboard, Excel and PDF."""

from html import escape
from io import BytesIO


def render(report, format):
    if format == "xlsx":
        return _excel(report)
    if format == "pdf":
        return _pdf(report)
    raise ValueError("Unsupported report format")


def _title(report):
    return f"NEWSIS Field Sales · {report['start']} to {report['end']} · Colombo"


def _excel(report):
    import xlsxwriter

    output = BytesIO()
    with xlsxwriter.Workbook(
        output,
        {"in_memory": True, "strings_to_formulas": False, "strings_to_urls": False},
    ) as book:
        header = book.add_format(
            {"bold": True, "bg_color": "#164C3F", "font_color": "#FFFFFF"}
        )
        number = book.add_format({"num_format": "#,##0.00;[Red](#,##0.00);0.00"})
        for title, section in report["sections"].items():
            sheet = book.add_worksheet(title)
            headings = section["columns"]
            sheet.merge_range(0, 0, 0, len(headings) - 1, _title(report), header)
            sheet.write_row(1, 0, headings, header)
            for col, heading in enumerate(headings):
                numeric = heading.endswith(("LKR", "%", "per call"))
                sheet.set_column(
                    col,
                    col,
                    max(17, len(heading) + 4) if numeric else 25,
                    number if numeric else None,
                )
            sheet.freeze_panes(2, 1)
            sheet.autofilter(1, 0, len(section["rows"]) + 1, len(headings) - 1)
            for i, row in enumerate(section["rows"], 2):
                sheet.write_row(i, 0, ["—" if v is None else v for v in row])
    return output.getvalue()


def _pdf(report):
    # No customer-supplied markup, remote resources, or local file paths.
    html = [
        """<!doctype html><meta charset="utf-8"><style>
        @page {size:A4 landscape;margin:12mm} body{font:10pt sans-serif;color:#172625}
        h1,h2{color:#164C3F;break-after:avoid} h1{font-size:17pt} h2{font-size:13pt}
        table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9pt}
        th,td{padding:4pt;text-align:left;overflow-wrap:anywhere;border-bottom:1px solid #c3dbd3}
        th{background:#164C3F;color:white} tr {break-inside:avoid}
        tr:nth-child(even){background:#eff6f5}
        </style>""",
        f"<h1>{escape(_title(report))}</h1>",
    ]
    for title, section in report["sections"].items():
        html.append(f"<h2>{escape(title)}</h2>")
        if not section["rows"]:
            html.append("<p>No records</p>")
            continue
        html.append("<table><thead><tr>")
        html.extend(f"<th>{escape(k)}</th>" for k in section["columns"])
        html.append("</tr></thead><tbody>")
        for row in section["rows"]:
            html.append("<tr>")
            for key, value in zip(section["columns"], row, strict=True):
                if value is None:
                    value = "—"
                elif key.endswith(("LKR", "%", "per call")):
                    value = f"{value:,.2f}"
                html.append(f"<td>{escape(str(value))}</td>")
            html.append("</tr>")
        html.append("</tbody></table>")
    document = "".join(html)
    try:
        from plutoprint import Book
    except ImportError:
        from frappe.utils.pdf import get_pdf

        return get_pdf(document, options={"orientation": "Landscape"})
    book = Book()
    book.load_html(document)
    output = BytesIO()
    book.write_to_pdf_stream(output)
    return output.getvalue()
