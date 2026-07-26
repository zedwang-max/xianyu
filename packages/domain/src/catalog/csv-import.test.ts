import { describe, expect, it } from "vitest";
import {
  CatalogCsvValidationError,
  MAX_CATALOG_CSV_BYTES,
  buildCatalogErrorReport,
  parseCatalogCsv,
} from "@xianyu/domain";

const encode = (value: string) => new TextEncoder().encode(value);

describe("catalog CSV import", () => {
  it("parses quoted UTF-8 rows and converts money to cents", () => {
    const parsed = parseCatalogCsv(
      encode(
        [
          "product_sku,title,description,variant_sku,variant_name,price,cost,stock",
          'P-1,"桌面, 标牌",测试,V-1,黑色,12.30,8,4',
        ].join("\n"),
      ),
    );
    expect(parsed.entries).toEqual([
      {
        valid: true,
        row: {
          rowNumber: 2,
          productSku: "P-1",
          title: "桌面, 标牌",
          description: "测试",
          variantSku: "V-1",
          variantName: "黑色",
          priceCents: 1230,
          costCents: 800,
          stock: 4,
        },
      },
    ]);
    expect(parsed.fileHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("returns row errors without rejecting the whole file", () => {
    const parsed = parseCatalogCsv(
      encode(
        ["product_sku,title,variant_sku,variant_name,price,stock", "P-1,,V-1,默认,-1.00,1.5"].join(
          "\n",
        ),
      ),
    );
    expect(parsed.entries[0]).toMatchObject({
      valid: false,
      rowNumber: 2,
      errors: [
        { field: "title", code: "REQUIRED" },
        { field: "price", code: "INVALID_NUMBER" },
        { field: "stock", code: "INVALID_INTEGER" },
      ],
    });
  });

  it("rejects extra columns and PostgreSQL integer overflow as row errors", () => {
    const parsed = parseCatalogCsv(
      encode(
        [
          "product_sku,title,variant_sku,variant_name,price,stock",
          "P-1,商品,V-1,默认,21474836.48,2147483648,extra",
        ].join("\n"),
      ),
    );
    expect(parsed.entries[0]).toMatchObject({
      valid: false,
      errors: [
        { code: "COLUMN_COUNT" },
        { field: "price", code: "OUT_OF_RANGE" },
        { field: "stock", code: "OUT_OF_RANGE" },
      ],
    });
  });

  it("rejects invalid headers, UTF-8, and oversized files", () => {
    expect(() => parseCatalogCsv(encode("title,price\nA,1"))).toThrow(CatalogCsvValidationError);
    expect(() => parseCatalogCsv(Uint8Array.from([0xff]))).toThrow("UTF-8");
    expect(() => parseCatalogCsv(new Uint8Array(MAX_CATALOG_CSV_BYTES + 1))).toThrow("不得超过");
  });

  it("neutralizes spreadsheet formulas in error reports", () => {
    const report = buildCatalogErrorReport([
      {
        rowNumber: 2,
        field: "title",
        code: "REQUIRED",
        message: "bad",
        value: '=HYPERLINK("x")',
      },
    ]);
    expect(report).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
