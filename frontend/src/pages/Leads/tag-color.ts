/* POST /tags accepts only hex colours (#RGB or #RRGGBB), so new tags get a hex value.
   These are the light-theme --primary, --warning, --destructive and --info tokens in hex. */
const TAG_HEX_PALETTE = ["#6B61EF", "#6B61EF", "#F0A92D", "#E8546B", "#488AF4", "#6B61EF"] as const;

export const pickTagColor = (tagName: string): string => {
  const hash = [...tagName].reduce((total, char) => total + char.charCodeAt(0), 0);
  return TAG_HEX_PALETTE[hash % TAG_HEX_PALETTE.length];
};
