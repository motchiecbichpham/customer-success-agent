import fs from "node:fs";
import { z } from "zod";
import { CRM_MAPPING_FILE } from "../../config/settings";
import { CRM_MAPPING_EXAMPLE } from "../../config/paths";

export const CrmMappingSchema = z.object({
  zendesk: z.object({
    groups: z.record(z.string(), z.number().nullable()),
  }),
  hubspot: z.object({
    newStageId: z.string(),

    owners: z.record(z.string(), z.string().nullable()),

    priorities: z.record(z.string(), z.string()),
    tierProperty: z.string(),
    healthScoreProperty: z.string(),
  }),
});

export type CrmMapping = z.infer<typeof CrmMappingSchema>;

export function loadCrmMapping(file = CRM_MAPPING_FILE): CrmMapping {
  const source = fs.existsSync(file) ? file : CRM_MAPPING_EXAMPLE;
  if (!fs.existsSync(source)) throw new Error(`No CRM mapping: neither ${file} nor ${CRM_MAPPING_EXAMPLE} exists`);
  const parsed = CrmMappingSchema.safeParse(JSON.parse(fs.readFileSync(source, "utf8")));
  if (!parsed.success) {
    throw new Error(`Invalid CRM mapping in ${source}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return parsed.data;
}
