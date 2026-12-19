import { crc32 } from "node:zlib";

interface WorkloadXlsxInput {
  organization: string;
  createdAt: Date;
  scope: "mine" | "team" | "all";
  days: number;
  active: number;
  completed: number;
  overdue: number;
  locale?: "fa" | "en";
}

const spreadsheetNamespace =
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationshipNamespace =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationshipNamespace =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const workbookContentType =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
const worksheetContentType =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";

function xmlText(value: string): string {
  return value
    .replace(
      // eslint-disable-next-line no-control-regex -- XML 1.0 explicitly permits tab, LF, and CR.
      /[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
      "\uFFFD",
    )
    .replace(/_x(?=[\da-fA-F]{4}_)/g, "_x005F_x")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\r", "&#13;");
}

/** Package the five OOXML parts using ZIP's store method. */
function zip(parts: ReadonlyArray<readonly [string, string]>): Buffer {
  const localRecords: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  let directorySize = 0;

  for (const [path, content] of parts) {
    const name = Buffer.from(path);
    const data = Buffer.from(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + content,
    );
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0021, 12); // 1980-01-01 in DOS date format
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);

    localRecords.push(local, name, data);
    directory.push(central, name);
    offset += local.length + name.length + data.length;
    directorySize += central.length + name.length;
  }

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localRecords, ...directory, end]);
}

export function renderWorkloadXlsx(input: WorkloadXlsxInput): Buffer {
  const persian = input.locale !== "en";
  const title = persian ? "گزارش حجم کار بازبینی" : "Review workload report";
  const scope = {
    mine: persian ? "شخصی" : "Personal",
    team: persian ? "تیم" : "Team",
    all: persian ? "همه موارد مجاز" : "All authorized",
  }[input.scope];
  const start = new Date(input.createdAt.getTime() - input.days * 86_400_000);
  const rows: (string | number)[][] = [
    [title],
    [persian ? "سازمان" : "Organization", input.organization],
    [
      persian ? "زمان ایجاد (UTC)" : "Generated at (UTC)",
      input.createdAt.toISOString(),
    ],
    [persian ? "دامنه" : "Scope", scope],
    [persian ? "تعداد روز" : "Days", input.days],
    [persian ? "شروع بازه (UTC)" : "Period start (UTC)", start.toISOString()],
    [
      persian ? "پایان بازه (UTC)" : "Period end (UTC)",
      input.createdAt.toISOString(),
    ],
    [persian ? "فعال" : "Active", input.active],
    [persian ? "تکمیل‌شده" : "Completed", input.completed],
    [persian ? "معوق" : "Overdue", input.overdue],
  ];
  return renderSheet(title, rows, persian);
}

export function caseXlsx(rows: string[][], locale: "fa" | "en"): Buffer {
  const persian = locale === "fa";
  return renderSheet(persian ? "گزارش پرونده" : "Case report", rows, persian);
}

function renderSheet(
  title: string,
  rows: (string | number)[][],
  persian: boolean,
): Buffer {
  const sheetData = rows
    .map((row, index) => {
      const rowNumber = index + 1;
      const cells = row
        .map((value, column) => {
          const ref = `${column === 0 ? "A" : "B"}${rowNumber}`;
          if (typeof value === "number") {
            return `<c r="${ref}" t="n"><v>${value}</v></c>`;
          }
          // Inline strings cannot be interpreted as worksheet formulas.
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join("");

  return zip([
    [
      "[Content_Types].xml",
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${workbookContentType}"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${worksheetContentType}"/>` +
        "</Types>",
    ],
    [
      "_rels/.rels",
      `<Relationships xmlns="${packageRelationshipNamespace}">` +
        `<Relationship Id="rId1" Type="${relationshipNamespace}/officeDocument" Target="xl/workbook.xml"/>` +
        "</Relationships>",
    ],
    [
      "xl/workbook.xml",
      `<workbook xmlns="${spreadsheetNamespace}" xmlns:r="${relationshipNamespace}">` +
        `<bookViews><workbookView/></bookViews><sheets><sheet name="${title}" sheetId="1" r:id="rId1"/></sheets>` +
        "</workbook>",
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<Relationships xmlns="${packageRelationshipNamespace}">` +
        `<Relationship Id="rId1" Type="${relationshipNamespace}/worksheet" Target="worksheets/sheet1.xml"/>` +
        "</Relationships>",
    ],
    [
      "xl/worksheets/sheet1.xml",
      `<worksheet xmlns="${spreadsheetNamespace}">` +
        `<sheetViews><sheetView workbookViewId="0" rightToLeft="${persian ? 1 : 0}"/></sheetViews>` +
        '<cols><col min="1" max="1" width="31" customWidth="1"/><col min="2" max="2" width="42" customWidth="1"/></cols>' +
        `<sheetData>${sheetData}</sheetData></worksheet>`,
    ],
  ]);
}
