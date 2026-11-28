import { CsvProspect, parseProspects } from './csv-import.service';

export type ProspectSourcePreview = { accepted: CsvProspect[]; errors: { row: number; reason: string }[]; fileHash: string; costCredits: number };
export interface ProspectSource {
  readonly type: string;
  preview(input: Buffer): ProspectSourcePreview;
}
export const csvProspectSource: ProspectSource = {
  type: 'CSV',
  preview(input) { return { ...parseProspects(input), costCredits: 0 }; },
};
