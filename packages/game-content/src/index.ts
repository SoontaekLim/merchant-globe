// Identity and display data from the v0.9.1 prototype. Economy parameters follow in F2.
export const baselineContent = {
  economyVersion: '0.9.1',
  cities: [
    { id: 'seoul', name: '서울' },
    { id: 'busan', name: '부산' },
    { id: 'fukuoka', name: '후쿠오카' },
    { id: 'osaka', name: '오사카' },
    { id: 'shanghai', name: '상하이' },
  ],
  products: [
    { id: 'rice', name: '쌀' },
    { id: 'tea', name: '차' },
    { id: 'silk', name: '비단' },
    { id: 'ceramic', name: '도자기' },
    { id: 'ginseng', name: '인삼' },
    { id: 'timber', name: '목재' },
    { id: 'iron', name: '철' },
    { id: 'spice', name: '향신료' },
    { id: 'fish', name: '수산물' },
    { id: 'paper', name: '종이' },
    { id: 'cotton', name: '면직물' },
    { id: 'copper', name: '구리' },
  ],
} as const;

export type CityId = (typeof baselineContent.cities)[number]['id'];
export type ProductId = (typeof baselineContent.products)[number]['id'];
