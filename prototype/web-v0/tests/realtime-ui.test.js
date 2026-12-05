'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../game-core.js');
const Realtime = require('../realtime-core.js');
const MarketDecision = require('../market-decision.js');
const TradeUX = require('../trade-ux.js');
const RemoteComparison = require('../remote-comparison.js');
const EventContext = require('../event-context.js');
const GrowthPlan = require('../growth-plan.js');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'realtime-app.js'), 'utf8');
const classic = fs.readFileSync(path.join(root, 'classic.html'), 'utf8');

function test(name, fn) {
  try { fn(); console.log('✓ ' + name); }
  catch (error) { console.error('✗ ' + name); throw error; }
}

test('실시간 앱에서 조회하는 모든 요소 ID는 기본 HTML에 존재한다', () => {
  const ids = [...app.matchAll(/\bel\(['"]([a-zA-Z][a-zA-Z0-9_-]*)['"]\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 30);
  for (const id of new Set(ids)) {
    assert.ok(html.includes('id="' + id + '"'), 'Missing realtime HTML element: ' + id);
  }
});

test('실시간 진입점과 30일 클래식은 서로 다른 엔트리 스크립트를 사용한다', () => {
  assert.ok(html.includes('src="realtime-core.js"'));
  assert.ok(html.includes('src="realtime-app.js"'));
  assert.ok(html.includes('src="market-decision.js"'));
  assert.ok(html.indexOf('src="market-decision.js"') < html.indexOf('src="realtime-app.js"'));
  assert.ok(html.includes('src="remote-comparison.js"'));
  assert.ok(html.indexOf('src="remote-comparison.js"') < html.indexOf('src="realtime-app.js"'));
  assert.ok(html.includes('src="event-context.js"'));
  assert.ok(html.indexOf('src="event-context.js"') < html.indexOf('src="realtime-app.js"'));
  assert.ok(html.includes('src="growth-plan.js"'));
  assert.ok(html.indexOf('src="growth-plan.js"') < html.indexOf('src="realtime-app.js"'));
  assert.ok(!html.includes('src="app.js"'));
  assert.ok(!html.includes('src="save-system.js"'));
  assert.ok(classic.includes('src="app.js"'));
  assert.ok(classic.includes('src="save-system.js"'));
  assert.ok(!classic.includes('src="realtime-app.js"'));
});

function launchApp(setup) {
  const GameClass = setup ? class extends Core.Game { constructor(options) { super(options); setup(this); } } : Core.Game;
  const elements = new Map();
  const storage = new Map();
  const downloads = [];
  let tick;
  let now = 100000;
  function element() {
    const listeners = {};
    return {
      style: {}, value: '', disabled: false, children: [],
      addEventListener(type, listener) { listeners[type] = listener; },
      dispatch(type) { listeners[type](); },
      append(...nodes) { this.children.push(...nodes); },
      appendChild(node) { this.children.push(node); return node; },
      replaceChildren(...nodes) { this.children = nodes; },
      click() {}, remove() {},
      querySelector: element
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
    querySelectorAll: () => [],
    addEventListener() {},
    body: element()
  };
  document.getElementById('speedSelect').value = '60000';
  document.getElementById('marketSort').value = 'default';
  vm.runInNewContext(app, {
    window: {
      MerchantGlobeCore: { ...Core, Game: GameClass }, MerchantGlobeRealtime: Realtime, MerchantGlobeTradeUX: TradeUX,
      MerchantGlobeMarketDecision: MarketDecision, MerchantGlobeRemoteComparison: RemoteComparison,
      MerchantGlobeEventContext: EventContext, MerchantGlobeGrowthPlan: GrowthPlan,
      setInterval(callback) { tick = callback; }
    },
    document,
    Date: class extends Date { static now() { return now; } },
    Blob,
    URL: {
      createObjectURL(blob) { downloads.push(blob); return 'blob:play-report'; },
      revokeObjectURL() {}
    },
    setTimeout(callback) { callback(); },
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value)
    }
  });
  return {
    setTime: (value) => { now = value; },
    tick, downloads, elements,
    saved: () => JSON.parse(storage.get('merchant-globe.realtime.save.v1'))
  };
}

test('긴 공백 직후 거래·속도 변경·내보내기는 같은 복구 제한을 적용한다', () => {
  for (const [id, event] of [['upgradeCargoBtn', 'click'], ['upgradeTransportBtn', 'click'], ['speedSelect', 'change'], ['exportBtn', 'click']]) {
    const page = launchApp();
    const target = 100000 + 600 * 60000;
    page.setTime(target);
    const button = page.elements.get(id);
    if (id === 'speedSelect') button.value = '10000';
    button.dispatch(event);
    const partial = page.saved();
    assert.equal(partial.checkpoint.economy.day, 251);
    assert.equal(partial.checkpoint.economy.cash, 10000);
    assert.equal(partial.activeMsPerDay, 60000);
    assert.equal(partial.recoveryTargetMs, target);
    assert.equal(page.downloads.length, 0);
    assert.equal(page.elements.get('exportBtn').disabled, true);
    assert.equal(page.elements.get('speedSelect').disabled, true);

    page.setTime(100000);
    page.tick();
    page.tick();
    assert.equal(page.saved().checkpoint.economy.day, 601);
    assert.equal(page.elements.get('exportBtn').disabled, false);
    assert.equal(page.elements.get('speedSelect').disabled, false);
    page.elements.get('exportBtn').dispatch('click');
    assert.equal(page.downloads.length, 1);
  }
});

test('상품 정렬을 바꾸어도 시장 경제·현금·화물·저장 행동을 변경하지 않는다', () => {
  const page = launchApp();
  const before = page.saved();
  const select = page.elements.get('marketSort');
  for (const mode of ['range-low', 'day-drop', 'default']) {
    select.value = mode;
    select.dispatch('change');
    assert.equal(page.elements.get('marketSortHelp').textContent.length > 0, true);
  }
  assert.deepEqual(page.saved(), before);
});

test('원격 비교 선택 변경은 미확인 시세를 공개하거나 저장을 변경하지 않는다', () => {
  const page = launchApp();
  const before = page.saved();
  const area = page.elements.get('remoteCompareList');
  assert.ok(area.innerHTML.includes('미확인 시세'));
  assert.ok(!area.innerHTML.includes('추정 손익'));
  const product = page.elements.get('compareProduct');
  product.value = 'fish';
  product.dispatch('change');
  const mode = page.elements.get('compareMode');
  mode.value = 'held';
  mode.dispatch('change');
  assert.ok(page.elements.get('compareSummary').textContent.includes('보유 수량 부족'));
  const qty = page.elements.get('compareQty');
  qty.value = '2';
  qty.dispatch('input');
  assert.ok(page.elements.get('compareSummary').textContent.includes('2개'));
  assert.deepEqual(page.saved(), before);
});

test('오프라인 복구 중 원격 비교는 숨기고 입력을 잠근다', () => {
  const page = launchApp();
  page.setTime(100000 + 600 * 60000);
  page.tick();
  assert.equal(page.elements.get('remoteCompareList').innerHTML, '');
  assert.equal(page.elements.get('compareLocalEvents').innerHTML, '');
  assert.equal(page.elements.get('compareProduct').disabled, true);
  page.tick();
  page.tick();
  assert.equal(page.elements.get('compareProduct').disabled, false);
  assert.ok(page.elements.get('remoteCompareList').innerHTML.length > 0);
});

test('현지 사건 및 원격 소문이 비교에 연결되지만 미확인 가격과 종료일을 공개하지 않는다', () => {
  const page = launchApp(game => {
    game.events.push(
      { id: 'local', cityId: 'seoul', productId: 'rice', title: '현지 축제', kind: 'demand', createdDay: 1, expiresDay: 3 },
      { id: 'remote', cityId: 'busan', productId: 'rice', title: '숨은 축제', kind: 'demand', createdDay: 1, expiresDay: 4 }
    );
  });
  const before = page.saved();
  const local = page.elements.get('compareLocalEvents');
  const remote = page.elements.get('remoteCompareList');
  assert.ok(local.innerHTML.includes('현지 축제'));
  assert.ok(local.innerHTML.includes('종료 예정 Day 3'));
  assert.ok(remote.innerHTML.includes('시장 변동 소문'));
  assert.ok(remote.innerHTML.includes('미확인 시세'));
  assert.ok(!remote.innerHTML.includes('숨은 축제'));
  assert.ok(!remote.innerHTML.includes('종료 예정 Day 4'));
  const select = page.elements.get('compareProduct');
  select.value = 'fish';
  select.dispatch('change');
  assert.ok(local.innerHTML.includes('현지 공개 사건 없음'));
  assert.ok(!remote.innerHTML.includes('시장 변동 소문'));
  assert.deepEqual(page.saved(), before);
});

test('상세 원격 정보는 도착일과 사건 종료일을 비교하되 추정 판매액을 조작하지 않는다', () => {
  const page = launchApp(game => {
    game.intelLevel = 2;
    game.events.push({ id: 'remote', cityId: 'busan', productId: 'rice', title: '부산 축제', kind: 'demand', createdDay: 1, expiresDay: 1 });
  });
  const remote = page.elements.get('remoteCompareList').innerHTML;
  assert.ok(remote.includes('부산 축제'));
  assert.ok(remote.includes('도착 전 종료 예정'));
  assert.ok(remote.includes('미확인 시세'));
  assert.ok(!remote.includes('추정 손익'));
});

test('시장 동향 바로가기는 비교 상품만 바꾸며 운송 중에는 동작하지 않는다', () => {
  const page = launchApp(game => {
    game.intelLevel = 1;
    game.events.push({ id: 'remote', cityId: 'busan', productId: 'fish', title: '숨은 축제', kind: 'demand', createdDay: 1, expiresDay: 4 });
  });
  const notices = page.elements.get('eventList');
  const notice = notices.children[0];
  assert.ok(notice.innerHTML.includes('부산 수산물 시장 보고'));
  assert.ok(!notice.innerHTML.includes('숨은 축제'));
  const button = notice.children.find(child => child.textContent === '이 상품 비교');
  assert.ok(button);
  const before = page.saved();
  button.dispatch('click');
  assert.equal(page.elements.get('compareProduct').value,'fish');
  assert.deepEqual(page.saved(),before);
  page.elements.get('routeList').children[0].dispatch('click');
  assert.equal(page.elements.get('compareProduct').disabled,true);
  assert.equal(page.elements.get('remoteCompareList').innerHTML,'');
  assert.equal(page.elements.get('compareLocalEvents').innerHTML,'');
  const transitSave = page.saved();
  button.dispatch('click');
  assert.deepEqual(page.saved(),transitSave);
});

test('성장 비교는 항로를 바꾸어도 저장을 변경하지 않으며 투자 후 즉시 갱신한다', () => {
  const page = launchApp();
  const before = page.saved();
  const route = page.elements.get('routeBudgetCity');
  route.value = 'shanghai';
  route.dispatch('change');
  assert.match(page.elements.get('growthContext').textContent,/상하이/);
  assert.match(page.elements.get('growthTransportEstimate').textContent,/투자비 회수/);
  assert.deepEqual(page.saved(), before);
  page.elements.get('upgradeTransportBtn').dispatch('click');
  assert.match(page.elements.get('growthTransport').textContent,/Lv.1/);
  assert.match(page.elements.get('growthContext').textContent,/₩4,000/);
  assert.equal(page.saved().actions.at(-1).type,'upgradeTransport');
  assert.equal(page.elements.get('upgradeCargoBtn').disabled,true);
  assert.equal(page.elements.get('upgradeTransportBtn').disabled,true);
});

test('운송 중 성장 투자 버튼이 모두 잠긴다', () => {
  const page = launchApp();
  page.elements.get('routeList').children[0].dispatch('click');
  for (const id of ['upgradeCargoBtn','upgradeIntelBtn','upgradeTransportBtn']) {
    assert.equal(page.elements.get(id).disabled,true);
  }
  assert.match(page.elements.get('growthTransportBudget').textContent,/투자 불가/);
});

console.log('\nAll Merchant Globe realtime UI contract tests passed.');
