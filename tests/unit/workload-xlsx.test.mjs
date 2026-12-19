import { crc32 } from "node:zlib";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  caseXlsx,
  renderWorkloadXlsx,
} from "../../apps/api/src/reports/workload-xlsx.ts";

function readZip(buffer) {
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50);
  const count = buffer.readUInt16LE(end + 10);
  const directorySize = buffer.readUInt32LE(end + 12);
  const directoryStart = buffer.readUInt32LE(end + 16);
  assert.equal(directoryStart + directorySize, end);
  const parts = new Map();
  let directory = directoryStart;
  let local = 0;
  for (let index = 0; index < count; index += 1) {
    assert.equal(buffer.readUInt32LE(directory), 0x02014b50);
    assert.equal(buffer.readUInt32LE(directory + 42), local);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50);
    assert.equal(buffer.readUInt16LE(local + 8), 0);
    const length = buffer.readUInt32LE(local + 18);
    const nameLength = buffer.readUInt16LE(local + 26);
    const name = buffer.toString("utf8", local + 30, local + 30 + nameLength);
    assert.equal(nameLength, buffer.readUInt16LE(directory + 28));
    assert.equal(
      name,
      buffer.toString("utf8", directory + 46, directory + 46 + nameLength),
    );
    local += 30 + nameLength;
    const data = buffer.subarray(local, local + length);
    const checksum = crc32(data);
    assert.equal(checksum, buffer.readUInt32LE(directory + 16));
    assert.equal(length, buffer.readUInt32LE(directory + 24));
    assert.match(data.toString(), /^<\?xml version="1\.0"/);
    parts.set(name, data.toString());
    local += length;
    directory += 46 + nameLength;
  }
  assert.equal(local, directoryStart);
  assert.equal(directory, end);
  return parts;
}

const input = {
  organization: "کاوش",
  createdAt: new Date("2026-12-03T08:13:52.000Z"),
  scope: "team",
  days: 7,
  active: 12,
  completed: 0,
  overdue: 3,
};

test("renders a Persian-first Open XML workbook with the actual authorized workload", () => {
  const parts = readZip(renderWorkloadXlsx(input));
  assert.deepEqual(
    [...parts.keys()],
    [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/worksheets/sheet1.xml",
    ],
  );
  assert.match(parts.get("_rels/.rels"), /Target="xl\/workbook\.xml"/);
  assert.match(
    parts.get("xl/workbook.xml"),
    /sheet name="گزارش حجم کار بازبینی"/u,
  );
  assert.match(
    parts.get("xl/_rels/workbook.xml.rels"),
    /Target="worksheets\/sheet1\.xml"/,
  );
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /کاوش/u);
  assert.match(sheet, />تیم</u);
  assert.match(sheet, /2026-11-26T08:13:52\.000Z/);
  assert.match(sheet, /2026-12-03T08:13:52\.000Z/);
  assert.match(sheet, /r="B8" t="n"><v>12<\/v>/);
  assert.match(sheet, /r="B9" t="n"><v>0<\/v>/);
  assert.match(sheet, /r="B10" t="n"><v>3<\/v>/);
});

test("case report workbook preserves localized key/value rows as literal cells", () => {
  const rows = [
    ["عنوان", "پروندهٔ آزمایشی"],
    ["متن", "=SUM(1,2)<script>"],
  ];
  for (const locale of ["fa", "en"]) {
    const parts = readZip(caseXlsx(rows, locale));
    const sheet = parts.get("xl/worksheets/sheet1.xml");
    assert.match(sheet, new RegExp(`rightToLeft="${locale === "fa" ? 1 : 0}"`));
    assert.match(sheet, /پروندهٔ آزمایشی/u);
    assert.match(
      sheet,
      /B2" t="inlineStr"><is><t xml:space="preserve">=SUM\(1,2\)&lt;script&gt;/,
    );
    assert.doesNotMatch(sheet, /<f\b|<script>/);
  }
});

test("stores formula-like and XML-breaking names as literal English worksheet text", () => {
  const parts = readZip(
    renderWorkloadXlsx({
      ...input,
      locale: "en",
      scope: "all",
      organization:
        '=HYPERLINK("https://example.test","open")<&>\u0000</t><f>2+2</f>_x0041_',
    }),
  );
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /rightToLeft="0"/);
  assert.match(sheet, />All authorized</);
  assert.match(
    sheet,
    /r="B2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK/,
  );
  assert.ok(
    sheet.includes(
      "&lt;&amp;&gt;�&lt;/t&gt;&lt;f&gt;2+2&lt;/f&gt;_x005F_x0041_",
    ),
  );
  assert.doesNotMatch(sheet, /<f\b|<hyperlink\b|\u0000/);
});
