export interface ListingDraftInput {
  productName: string;
  condition: string;
  highlights: readonly string[];
  defects: readonly string[];
  price: number;
}

export interface ListingDraftOutput {
  title: string;
  description: string;
  provider: string;
}

export interface DraftGenerationProvider {
  generateListingDraft(input: ListingDraftInput): Promise<ListingDraftOutput>;
}

export class TemplateDraftGenerationProvider implements DraftGenerationProvider {
  async generateListingDraft(input: ListingDraftInput): Promise<ListingDraftOutput> {
    const title = `${input.productName}｜${input.condition}`.slice(0, 60);
    const highlights = input.highlights.map((item) => `- ${item}`).join("\n");
    const defects =
      input.defects.length > 0
        ? input.defects.map((item) => `- ${item}`).join("\n")
        : "- 暂无已知瑕疵";
    return {
      title,
      description: `${input.productName}\n\n成色：${input.condition}\n\n亮点：\n${highlights}\n\n已知情况：\n${defects}\n\n标价：¥${input.price.toFixed(2)}\n\n请在发布前再次核对实际状态。`,
      provider: "template",
    };
  }
}
