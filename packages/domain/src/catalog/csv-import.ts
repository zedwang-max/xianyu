import { createHash } from "node:crypto";

export const MAX_CATALOG_CSV_BYTES = 5 * 1024 * 1024;
export const catalogCsvRequiredHeaders = [
  "product_sku",
  "title",
  "variant_sku",
  "variant_name",
  "price",
  "stock",
] as const;
export const catalogCsvOptionalHeaders = ["description", "cost"] as const;

export interface CatalogImportRow {
  rowNumber: number;
  productSku: string;
  title: string;
  description?: string;
  variantSku: string;
  variantName: string;
  priceCents: number;
  costCents?: number;
  stock: number;
}

export interface CatalogImportRowError {
  rowNumber: number;
  field: string;
  code: "REQUIRED" | "INVALID_NUMBER" | "INVALID_INTEGER" | "OUT_OF_RANGE" | "COLUMN_COUNT";
  message: string;
  value: string;
}

export type CatalogImportEntry =
  | { valid: true; row: CatalogImportRow }
  | { valid: false; rowNumber: number; errors: readonly CatalogImportRowError[] };

export interface ParsedCatalogCsv {
  fileHash: string;
  text: string;
  entries: readonly CatalogImportEntry[];
}

export class CatalogCsvValidationError extends Error {
  constructor(
    readonly code:
      "FILE_TOO_LARGE" | "INVALID_UTF8" | "EMPTY_FILE" | "MALFORMED_CSV" | "INVALID_HEADERS",
    message: string,
  ) {
    super(message);
    this.name = "CatalogCsvValidationError";
  }
}

const POSTGRES_INTEGER_MAX = 2_147_483_647;

function parseCsvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"') {
      if (field.length > 0) {
        throw new CatalogCsvValidationError("MALFORMED_CSV", "CSV 引号只能出现在字段开头");
      }
      quoted = true;
    } else if (character === ",") {
      record.push(field);
      field = "";
    } else if (character === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (character !== "\r") {
      field += character;
    }
  }
  if (quoted) {
    throw new CatalogCsvValidationError("MALFORMED_CSV", "CSV 存在未闭合的引号");
  }
  record.push(field);
  if (record.some((value) => value.length > 0) || records.length === 0) records.push(record);
  return records;
}

function parseMoney(
  value: string,
  rowNumber: number,
  field: string,
  required: boolean,
  errors: CatalogImportRowError[],
): number | undefined {
  if (value.trim() === "") {
    if (required) {
      errors.push({ rowNumber, field, code: "REQUIRED", message: `${field} 为必填项`, value });
    }
    return undefined;
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) {
    errors.push({
      rowNumber,
      field,
      code: "INVALID_NUMBER",
      message: `${field} 必须是最多两位小数的非负数字`,
      value,
    });
    return undefined;
  }
  const cents = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(cents) || cents > POSTGRES_INTEGER_MAX) {
    errors.push({
      rowNumber,
      field,
      code: "OUT_OF_RANGE",
      message: `${field} 超出可处理范围`,
      value,
    });
    return undefined;
  }
  return cents;
}

function requiredValue(
  values: Readonly<Record<string, string>>,
  field: string,
  rowNumber: number,
  errors: CatalogImportRowError[],
): string {
  const value = values[field]?.trim() ?? "";
  if (value.length === 0) {
    errors.push({ rowNumber, field, code: "REQUIRED", message: `${field} 为必填项`, value });
  }
  return value;
}

export function parseCatalogCsv(bytes: Uint8Array): ParsedCatalogCsv {
  if (bytes.byteLength > MAX_CATALOG_CSV_BYTES) {
    throw new CatalogCsvValidationError(
      "FILE_TOO_LARGE",
      `CSV 文件不得超过 ${MAX_CATALOG_CSV_BYTES} 字节`,
    );
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new CatalogCsvValidationError("INVALID_UTF8", "CSV 必须使用 UTF-8 编码");
  }
  text = text.replace(/^\uFEFF/, "");
  if (text.trim().length === 0) {
    throw new CatalogCsvValidationError("EMPTY_FILE", "CSV 文件为空");
  }

  const records = parseCsvRecords(text);
  const headers = records[0]!.map((header) => header.trim().toLowerCase());
  const allowedHeaders = new Set([...catalogCsvRequiredHeaders, ...catalogCsvOptionalHeaders]);
  const missing = catalogCsvRequiredHeaders.filter((header) => !headers.includes(header));
  const unknown = headers.filter((header) => !allowedHeaders.has(header as never));
  const duplicates = headers.filter((header, index) => headers.indexOf(header) !== index);
  if (missing.length > 0 || unknown.length > 0 || duplicates.length > 0) {
    throw new CatalogCsvValidationError(
      "INVALID_HEADERS",
      [
        missing.length > 0 ? `缺少列: ${missing.join(", ")}` : "",
        unknown.length > 0 ? `未知列: ${unknown.join(", ")}` : "",
        duplicates.length > 0 ? `重复列: ${[...new Set(duplicates)].join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("; "),
    );
  }

  const entries: CatalogImportEntry[] = [];
  for (let index = 1; index < records.length; index += 1) {
    const record = records[index]!;
    if (record.every((value) => value.trim().length === 0)) continue;
    const rowNumber = index + 1;
    const values = Object.fromEntries(
      headers.map((header, column) => [header, record[column] ?? ""]),
    );
    const errors: CatalogImportRowError[] = [];
    if (record.length !== headers.length) {
      errors.push({
        rowNumber,
        field: "$row",
        code: "COLUMN_COUNT",
        message: `本行有 ${record.length} 列，应为 ${headers.length} 列`,
        value: String(record.length),
      });
    }
    const productSku = requiredValue(values, "product_sku", rowNumber, errors);
    const title = requiredValue(values, "title", rowNumber, errors);
    const variantSku = requiredValue(values, "variant_sku", rowNumber, errors);
    const variantName = requiredValue(values, "variant_name", rowNumber, errors);
    const priceCents = parseMoney(values.price ?? "", rowNumber, "price", true, errors);
    const costCents = parseMoney(values.cost ?? "", rowNumber, "cost", false, errors);
    const stockValue = values.stock?.trim() ?? "";
    let stock: number | undefined;
    if (stockValue.length === 0) {
      errors.push({
        rowNumber,
        field: "stock",
        code: "REQUIRED",
        message: "stock 为必填项",
        value: stockValue,
      });
    } else if (!/^\d+$/.test(stockValue)) {
      errors.push({
        rowNumber,
        field: "stock",
        code: "INVALID_INTEGER",
        message: "stock 必须是非负整数",
        value: stockValue,
      });
    } else {
      stock = Number(stockValue);
      if (!Number.isSafeInteger(stock) || stock > POSTGRES_INTEGER_MAX) {
        errors.push({
          rowNumber,
          field: "stock",
          code: "OUT_OF_RANGE",
          message: "stock 超出可处理范围",
          value: stockValue,
        });
      }
    }
    if (errors.length > 0 || priceCents === undefined || stock === undefined) {
      entries.push({ valid: false, rowNumber, errors });
    } else {
      entries.push({
        valid: true,
        row: {
          rowNumber,
          productSku,
          title,
          ...(values.description?.trim() ? { description: values.description.trim() } : {}),
          variantSku,
          variantName,
          priceCents,
          ...(costCents === undefined ? {} : { costCents }),
          stock,
        },
      });
    }
  }
  if (entries.length === 0) {
    throw new CatalogCsvValidationError("EMPTY_FILE", "CSV 没有可处理的数据行");
  }
  return {
    fileHash: createHash("sha256").update(bytes).digest("hex"),
    text,
    entries,
  };
}

function escapeCsvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCatalogErrorReport(
  errors: readonly CatalogImportRowError[],
  includeHeader = true,
): string {
  const lines = includeHeader ? ['"row","field","code","message","value"'] : [];
  for (const error of errors) {
    lines.push(
      [error.rowNumber, error.field, error.code, error.message, error.value]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return lines.length > 0 ? `${lines.join("\r\n")}\r\n` : "";
}
