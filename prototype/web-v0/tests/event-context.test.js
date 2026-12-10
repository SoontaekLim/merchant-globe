'use strict';
const assert = require('node:assert/strict');
const { Game, CITIES } = require('../game-core.js');
const TradeUX = require('../trade-ux.js');
const RemoteComparison = require('../remote-comparison.js');
const { forMarket } = require('../event-context.js');

function test(name, fn) { fn(); console.log('✓ ' + name); }
const event = (extra = {}) => ({ cityId: 'busan', productId: 'rice', precision: 'full',
  title: '부산 축제', kind: 'demand', createdDay: 5, expiresDay: 8, impact: 99, ...extra });
const inspect = (events, days = 1, captured = null) => forMarket(events, 'busan', 'rice', 6, days, captured);

test('해당 도시 및 상품의 공개된 사건만 표시한다', () => {
  const rows = inspect([event(), event({cityId:'seoul'}), event({productId:'fish'}), event({precision:'private'})]);
  assert.equal(rows.length, 1);
  assert.match(rows[0].label, /수요 증가/);
});

test('Lv.0 소문은 숨은 방향, 제목, 날짜, 영향 값을 읽지 않는다', () => {
  const rumor = { cityId:'busan', productId:'rice', precision:'rumor' };
  for (const key of ['kind','title','createdDay','expiresDay','impact','scenario','description','demandTargetMultiplier']) {
    Object.defineProperty(rumor,key,{get(){throw Error('private: '+key);}});
  }
  assert.deepEqual(inspect([rumor],3,1),[{label:'시장 변동 소문 · 방향·종료일 미확인', timing:null, observation:null}]);
});

test('Lv.1 보고는 방향만 사용하고 상세 제목과 날짜를 읽지 않는다', () => {
  const partial = {cityId:'busan', productId:'rice', precision:'partial',kind:'supply'};
  for (const key of ['title','createdDay','expiresDay','impact','scenario','description']) {
    Object.defineProperty(partial,key,{get(){throw Error('private: '+key);}});
  }
  const [row] = inspect([partial],3,1);
  assert.match(row.label,/가격 하락 압력/);
  assert.equal(row.timing,'종료일 미확인');
  assert.equal(row.observation,null);
});

test('상세 사건의 도착 전·당일·이후 경계를 올바르게 구분한다', () => {
  assert.match(inspect([event()],1)[0].timing,/도착 예정일이 종료일 이전/);
  assert.match(inspect([event()],2)[0].timing,/종료일에 도착 예정/);
  assert.match(inspect([event()],3)[0].timing,/도착 전 종료 예정/);
});

test('현지 사건의 남은 기간과 마지막 날, 만료된 사건을 처리한다', () => {
  assert.match(inspect([event()],0)[0].timing,/2일 남음/);
  assert.match(inspect([event({expiresDay:6})],0)[0].timing,/오늘 종료일/);
  assert.deepEqual(inspect([event({expiresDay:5})],0),[]);
});

test('상세 기록에서 사건 발생 전 시세와 같은 날 시세를 구분한다', () => {
  assert.match(inspect([event()],1,4)[0].observation,/발생 전 기록/);
  assert.match(inspect([event()],1,5)[0].observation,/전후 순서 미확인/);
  for (const value of [null,6,7,0]) assert.equal(inspect([event()],1,value)[0].observation,null);
});

test('상반된 복수 사건은 상쇄하거나 확정 수익으로 환산하지 않는다', () => {
  const rows = inspect([event(),event({kind:'supply',title:'증산'}),event({kind:'shortage',title:'공급 차질'})]);
  assert.equal(rows.length,3);
  assert.match(rows[0].label,/상승 압력/);
  assert.match(rows[1].label,/하락 압력/);
  assert.match(rows[2].label,/상승 압력/);
  assert.ok(rows.every(row => Object.keys(row).sort().join(',') === 'label,observation,timing'));
});

test('실제 정보망 단계 및 현지 공개 규칙에 맞춰 표시한다', () => {
  const game = new Game({seed: 321,maxDay:100});
  game.day=6;
  game.events.push(event({precision:undefined}),event({cityId:'seoul',title:'서울 축제',precision:undefined}));
  const local = () => forMarket(game.marketRumors(),'seoul','rice',game.day);
  const remote = () => inspect(game.marketRumors());
  assert.match(local()[0].label,/서울 축제/);
  assert.match(remote()[0].label,/소문/);
  game.intelLevel=1;
  assert.match(remote()[0].label,/수요 증가/);
  assert.equal(remote()[0].timing,'종료일 미확인');
  game.intelLevel=2;
  assert.match(remote()[0].label,/부산 축제/);
  assert.match(remote()[0].timing,/Day 8/);
});

test('사건 해석을 반복해도 경제 상태·난수·기존 무역 견적은 변하지 않는다', () => {
  const game = new Game({seed:321,maxDay:100});
  game.day=6;
  game.events.push(event({precision:undefined}));
  game.intelSnapshots.busan = {rice:{productId:'rice',price:1000,capturedDay:4,previousPrice:null}};
  const before = JSON.stringify(game);
  const rngBefore = game.rng.getState();
  const quote = () => RemoteComparison.compare(game,Object.keys(CITIES),'rice',1,'buy',TradeUX);
  const estimate = quote();
  inspect(game.marketRumors(),1,4);
  inspect(game.marketRumors(),3,4);
  assert.deepEqual(quote(),estimate);
  assert.equal(JSON.stringify(game),before);
  assert.equal(game.rng.getState(),rngBefore);
});
