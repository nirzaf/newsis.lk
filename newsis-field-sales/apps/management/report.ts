import { zipSync } from 'fflate'

const strToU8 = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const mime = 'application/vnd.oasis.opendocument.spreadsheet'
const xml = (s: string) =>
  [...s]
    .filter((c) => c >= ' ' || '\n\r\t'.includes(c))
    .join('')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

// Typed cells keep monetary amounts numeric and user input out of formulas.
export function spreadsheet(rows: (string | number)[][]) {
  const body = rows
    .map(
      (row) =>
        '<table:table-row>' +
        row
          .map((value) => {
            const type =
              typeof value === 'number' && Number.isFinite(value)
                ? 'office:value-type="float" office:value="' + value + '"'
                : 'office:value-type="string"'
            return (
              '<table:table-cell ' + type + '><text:p>' + xml(String(value)) + '</text:p></table:table-cell>'
            )
          })
          .join('') +
        '</table:table-row>',
    )
    .join('')
  const ns = 'urn:oasis:names:tc:opendocument:xmlns:'
  const manifest = `<manifest:manifest xmlns:manifest="${ns}manifest:1.0" manifest:version="1.2">
    <manifest:file-entry manifest:full-path="/" manifest:media-type="${mime}"/>
    <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  </manifest:manifest>`
  const content = `<office:document-content xmlns:office="${ns}office:1.0" xmlns:table="${ns}table:1.0" xmlns:text="${ns}text:1.0" office:version="1.2">
    <office:body><office:spreadsheet><table:table table:name="NEWSIS">${body}</table:table></office:spreadsheet></office:body>
  </office:document-content>`
  return new Blob(
    [
      new Uint8Array(
        zipSync({
          mimetype: [strToU8(mime), { level: 0 }],
          'META-INF/manifest.xml': strToU8(manifest),
          'content.xml': strToU8(content),
        }),
      ),
    ],
    { type: mime },
  )
}
