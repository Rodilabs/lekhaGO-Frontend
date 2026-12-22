// Words for the price check in the item form.

export const priceCheckEn = {
  title: 'Check these prices',
  intro: 'These prices look unusual. Please check them before saving.',
  fields: {
    salePrice: 'Sale price',
    purchasePrice: 'Purchase price',
    secondarySalePrice: 'Secondary price',
    mrpPrice: 'MRP',
    onlinePrice: 'Online price',
    compareAtPrice: 'Was price',
  },
  drop: "{{field}} for '{{name}}' was {{before}}, now {{after}}",
  dropNoName: '{{field}} was {{before}}, now {{after}}',
  compareAt: "Was price for '{{name}}' is {{before}}, but the price is {{after}}. The was price should be higher.",
  compareAtNoName: 'Was price is {{before}}, but the price is {{after}}. The was price should be higher.',
  goBack: 'Go back',
  saveAnyway: 'Save anyway',
};

export const priceCheckNe = {
  title: 'यी मूल्य जाँच्नुहोस्',
  intro: 'यी मूल्य असामान्य देखिन्छन्। सेभ गर्नुअघि जाँच्नुहोस्।',
  fields: {
    salePrice: 'बिक्री मूल्य',
    purchasePrice: 'खरिद मूल्य',
    secondarySalePrice: 'दोस्रो मूल्य',
    mrpPrice: 'एमआरपी',
    onlinePrice: 'अनलाइन मूल्य',
    compareAtPrice: 'पहिलेको मूल्य',
  },
  drop: "'{{name}}' को {{field}} {{before}} थियो, अहिले {{after}}",
  dropNoName: '{{field}} {{before}} थियो, अहिले {{after}}',
  compareAt: "'{{name}}' को पहिलेको मूल्य {{before}} छ, तर मूल्य {{after}} छ। पहिलेको मूल्य बढी हुनुपर्छ।",
  compareAtNoName: 'पहिलेको मूल्य {{before}} छ, तर मूल्य {{after}} छ। पहिलेको मूल्य बढी हुनुपर्छ।',
  goBack: 'फर्कनुहोस्',
  saveAnyway: 'जसरी पनि सेभ गर्नुहोस्',
};
