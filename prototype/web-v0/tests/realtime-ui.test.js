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

function launchApp(setup, initialStorage = []) {
  const GameClass = setup ? class extends Core.GameV091 { constructor(options) { super(options); setup(this); } } : Core.GameV091;
  const elements = new Map();
  const storage = new Map(initialStorage);
  const downloads = [];
  let tick;
  let now = 100000;
  let failWrites = false;
  function element() {
    const listeners = {};
    const selectors = new Map();
    return {
      style: {}, dataset: {}, attributes: {}, value: '', disabled: false, children: [],
      setAttribute(name,value) { this.attributes[name]=value; },
      removeAttribute(name) { delete this.attributes[name]; },
      addEventListener(type, listener) { listeners[type] = listener; },
      dispatch(type) { listeners[type]({preventDefault(){}}); },
      open: false, showModal() { this.open = true; }, close() { this.open = false; },
      append(...nodes) { this.children.push(...nodes); },
      appendChild(node) { this.children.push(node); return node; },
      replaceChildren(...nodes) { this.children = nodes; },
      click() {}, remove() {},
      querySelector(selector) {
        if (!selectors.has(selector)) selectors.set(selector, element());
        return selectors.get(selector);
      }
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
      MerchantGlobeCore: { ...Core, GameV091: GameClass }, MerchantGlobeRealtime: Realtime, MerchantGlobeTradeUX: TradeUX,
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
      setItem: (key, value) => { if (failWrites) throw Error('test storage blocked'); storage.set(key, value); }
    }
  });
  return {
    setTime: (value) => { now = value; },
    failWrites: (value) => { failWrites = value; },
    tick, downloads, elements, storage,
    saved: () => JSON.parse(storage.get('merchant-globe.realtime.save.v0.9.1'))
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
  assert.equal(page.elements.get('upgradeCargoBtn').disabled,false);
  assert.equal(page.elements.get('upgradeTransportBtn').disabled,false);
});

test('운송 중 성장 투자 버튼이 모두 잠긴다', () => {
  const page = launchApp();
  page.elements.get('routeList').children[0].dispatch('click');
  for (const id of ['upgradeCargoBtn','upgradeIntelBtn','upgradeTransportBtn']) {
    assert.equal(page.elements.get(id).disabled,true);
  }
  assert.match(page.elements.get('growthTransportBudget').textContent,/투자 불가/);
});

// Make the tick boundary deterministic without changing production economy rules.
function reserveTestPage(priceAfter, routeAfter, keep = true) {
  let game;
  const page = launchApp(instance => {
    game = instance;
    const originalPrice = game.executionPrice.bind(game);
    const originalRoute = game.routeInfo.bind(game);
    game.executionPrice = (city, product, qty, side) =>
      city === 'seoul' && product === 'rice' && side === 'buy'
        ? (game.day === 1 ? 800 : priceAfter)
        : originalPrice(city, product, qty, side);
    game.routeInfo = (from, to) => {
      const route = originalRoute(from, to);
      return route && from === 'seoul' && to === 'busan'
        ? { ...route, cost: game.day === 1 ? 2000 : routeAfter }
        : route;
    };
  });
  const checkbox = page.elements.get('keepTravelCost');
  checkbox.checked = keep;
  const select = page.elements.get('routeBudgetCity');
  select.value = 'busan';
  select.dispatch('change');
  const card = page.elements.get('marketList').children[0];
  const button = card.querySelector('.rt-max');
  assert.equal(button.disabled, false);
  assert.ok(card.innerHTML.includes(keep ? '이동비 확보 10개' : '최대 12개'));
  page.setTime(160000); // click on the next economic day before the timer renders
  return { page, game, button };
}

for (const [label, priceAfter, routeAfter, expected] of [
  ['상품 가격 상승', 900, 2000, 8],
  ['항로 비용 상승', 800, 3000, 8],
  ['가격과 항로 비용 동시 상승', 900, 3000, 7],
  ['가격 하락 시 표시 수량 초과 방지', 600, 2000, 10]
]) {
  test('이동비 확보 매입: ' + label, () => {
    const { page, game, button } = reserveTestPage(priceAfter, routeAfter);
    button.dispatch('click');
    assert.equal(game.day, 2);
    assert.equal(game.inventory.rice.qty, expected);
    assert.equal(game.cash, 10000 - expected * priceAfter);
    assert.ok(game.cash >= routeAfter);
    const action = page.saved().actions.at(-1);
    assert.equal(action.type, 'buy');
    assert.equal(action.qty, expected);
    assert.equal(action.control, 'reserve_max_buy');
    assert.ok(page.elements.get('toast').textContent.includes('확보'));
    if (expected < 10) assert.ok(page.elements.get('toast').textContent.includes('수량 조정'));
  });
}

test('이동비 확보 가능 수량이 0이면 매입 행동을 기록하지 않는다', () => {
  const { page, game, button } = reserveTestPage(800, 10000);
  button.dispatch('click');
  assert.equal(game.day, 2);
  assert.equal(game.inventory.rice.qty, 0);
  assert.equal(game.cash, 10000);
  assert.ok(!page.saved().actions.some(action => action.type === 'buy'));
  assert.ok(page.elements.get('toast').textContent.includes('매입할 수 없습니다'));
});

test('일반 최대 매입은 이동비 확보 조건을 강제하지 않는다', () => {
  const { page, game, button } = reserveTestPage(800, 3000, false);
  button.dispatch('click');
  assert.equal(game.inventory.rice.qty, 12);
  assert.equal(game.cash, 400);
  assert.equal(page.saved().actions.at(-1).control, 'max_buy');
});

test('이전 경제 저장을 덮어쓰지 않고 신규 경제 저장 슬롯만 사용한다',()=>{
  const legacy=new Realtime.RealtimeSession({GameClass:Core.Game,seed:'old-save',startedAtMs:100000,msPerDay:60000});
  const old=JSON.stringify(legacy.toSave());
  const page=launchApp(undefined,[['merchant-globe.realtime.save.v1',old]]);
  assert.equal(page.storage.get('merchant-globe.realtime.save.v1'),old);
  assert.equal(page.saved().economyVersion,'0.9.1');
  assert.match(page.elements.get('toast').textContent,/보존/);
  page.elements.get('upgradeCargoBtn').dispatch('click');
  assert.equal(page.saved().actions.at(-1).type,'upgradeCargo');
  const reload=launchApp(undefined,[...page.storage]);
  assert.deepEqual(reload.saved(),page.saved());
  assert.equal(reload.storage.get('merchant-globe.realtime.save.v1'),old);
});

console.log('\nAll Merchant Globe realtime UI contract tests passed.');

test('모바일 메뉴와 상품 선택은 실제 경제 저장을 바꾸지 않고 선택 상태를 유지한다', () => {
  const page=launchApp(), before=page.saved();
  const shell=page.elements.get('gameShell');
  assert.equal(shell.dataset.mobileView,'market');
  assert.equal(page.elements.get('nav-market').attributes['aria-current'],'page');
  for(const view of ['cargo','move','contracts','more','market']){
    page.elements.get('nav-'+view).dispatch('click');
    assert.equal(shell.dataset.mobileView,view);
    assert.equal(page.elements.get('nav-'+view).attributes['aria-current'],'page');
  }
  assert.equal(page.elements.get('nav-more').attributes['aria-current'],undefined);
  const first=page.elements.get('marketList').children[0];
  assert.ok(first.innerHTML.includes('rt-mobile-product'));
  first.querySelector('.rt-mobile-product').dispatch('click');
  assert.equal(shell.dataset.productSelected,'true');
  assert.equal(page.elements.get('marketBack').hidden,false);
  assert.ok(page.elements.get('marketList').children[0].className.includes('rt-product-selected'));
  page.elements.get('tradeQty').value='1';
  page.elements.get('tradeQty').dispatch('input');
  assert.equal(shell.dataset.productSelected,'true');
  page.elements.get('marketBack').dispatch('click');
  assert.equal(shell.dataset.productSelected,'false');
  assert.deepEqual(page.saved(),before);
});
test('모바일 상품 상세의 기존 거래 버튼과 운송 잠금이 같은 세션을 사용한다', () => {
  const page=launchApp(), shell=page.elements.get('gameShell');
  page.elements.get('marketList').children[0].querySelector('.rt-mobile-product').dispatch('click');
  page.elements.get('tradeQty').value='1';
  page.elements.get('tradeQty').dispatch('input');
  page.elements.get('marketList').children[0].querySelector('.rt-buy').dispatch('click');
  assert.ok(page.saved().actions.some(a=>a.type==='buy'&&a.qty===1));
  assert.equal(page.elements.get('mobileCargoCount').textContent,'1 / 20');
  page.elements.get('nav-move').dispatch('click');
  page.elements.get('routeList').children[0].dispatch('click');
  assert.equal(shell.dataset.productSelected,'false');
  assert.equal(shell.dataset.transit,'true');
  assert.ok(page.elements.get('marketList').innerHTML.includes('운송 중'));
  assert.ok(page.saved().actions.some(a=>a.type==='startTravel'));
});
test('모바일 패널과 개발 도구는 기존 DOM ID를 중복하지 않고 별도 화면으로 구성된다', () => {
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const view of ['market','cargo','move','contracts','more']){
    assert.ok(html.includes('id="nav-'+view+'"'));
    assert.ok(html.includes('data-mobile-panel="'+view+'"'));
  }
  const settings=html.slice(html.indexOf('class="panel rt-settings-panel"'));
  for(const id of ['speedSelect','exportBtn','saveBtn','deleteSaveBtn'])assert.ok(settings.includes('id="'+id+'"'));
  const css=fs.readFileSync(path.join(root,'realtime.css'),'utf8');
  assert.ok(css.includes('safe-area-inset-bottom'));
  assert.ok(css.includes('min-height: 44px'));
});

test('앱 셸은 HUD·스크롤 콘텐츠·메뉴를 분리하고 전체 화면 높이를 사용한다', () => {
  assert.ok(html.includes('id="gameHud"'));
  assert.ok(html.includes('id="gameContent"'));
  assert.ok(html.includes('viewport-fit=cover'));
  const css=fs.readFileSync(path.join(root,'realtime.css'),'utf8');
  assert.ok(css.includes('height: 100dvh'));
  assert.ok(css.includes('grid-template-rows: auto minmax(0,1fr) auto'));
  const page=launchApp();
  assert.equal(page.elements.get('mobileAssets').textContent,page.elements.get('assets').textContent);
});

test('새 게임·저장 초기화는 브라우저 confirm 없이 명시적 확인 및 취소를 지원한다', () => {
  const legacy='merchant-globe.realtime.save.v1', classic='merchant-globe.mvp.save.v1';
  const page=launchApp(undefined,[[legacy,'old-economy'],[classic,'classic-save']]);
  page.elements.get('tradeQty').value='1';
  page.elements.get('tradeQty').dispatch('input');
  page.elements.get('marketList').children[0].querySelector('.rt-buy').dispatch('click');
  page.elements.get('routeList').children[0].dispatch('click');
  const before=page.saved();
  assert.ok(before.actions.length>=2);
  page.elements.get('newGameBtn').dispatch('click');
  assert.equal(page.elements.get('resetDialog').open,true);
  assert.deepEqual(page.saved(),before);
  page.elements.get('resetCancelBtn').dispatch('click');
  assert.equal(page.elements.get('resetDialog').open,false);
  assert.deepEqual(page.saved(),before);
  page.elements.get('newGameBtn').dispatch('click');
  page.elements.get('resetDialog').dispatch('cancel');
  assert.deepEqual(page.saved(),before);
  page.elements.get('newGameBtn').dispatch('click');
  page.setTime(102000);
  page.elements.get('resetConfirmBtn').dispatch('click');
  const after=page.saved();
  assert.equal(after.actions.length,0);
  assert.equal(after.seed,102000);
  assert.equal(page.elements.get('cash').textContent,'₩10,000');
  assert.equal(page.elements.get('mobileCargoCount').textContent,'0 / 20');
  assert.equal(page.elements.get('gameShell').dataset.transit,'false');
  assert.equal(page.elements.get('gameShell').dataset.mobileView,'market');
  assert.equal(page.elements.get('resetDialog').open,false);
  const reopened=launchApp(undefined,[...page.storage]);
  assert.equal(reopened.elements.get('cash').textContent,'₩10,000');
  for(const key of [legacy,classic])assert.equal(reopened.storage.get(key),page.storage.get(key));
  page.elements.get('deleteSaveBtn').dispatch('click');
  assert.equal(page.elements.get('resetTitle').textContent,'저장 초기화');
  page.setTime(103000);
  page.elements.get('resetConfirmBtn').dispatch('click');
  assert.equal(page.saved().seed,103000);
  assert.equal(page.storage.get(legacy),'old-economy');
  assert.equal(page.storage.get(classic),'classic-save');
});
test('새 게임 저장 실패는 기존 세션과 저장을 보존하고 재시도 가능하다', () => {
  const page=launchApp();
  page.elements.get('tradeQty').value='1';
  page.elements.get('tradeQty').dispatch('input');
  page.elements.get('marketList').children[0].querySelector('.rt-buy').dispatch('click');
  const before=page.saved(), cash=page.elements.get('cash').textContent;
  page.elements.get('deleteSaveBtn').dispatch('click');
  page.failWrites(true);
  page.elements.get('resetConfirmBtn').dispatch('click');
  assert.deepEqual(page.saved(),before);
  assert.equal(page.elements.get('cash').textContent,cash);
  assert.equal(page.elements.get('mobileCargoCount').textContent,'1 / 20');
  assert.equal(page.elements.get('resetDialog').open,true);
  assert.equal(page.elements.get('resetError').hidden,false);
  assert.match(page.elements.get('resetError').textContent,/기존 진행은 유지/);
  page.failWrites(false);
  page.setTime(104000);
  page.elements.get('resetConfirmBtn').dispatch('click');
  assert.equal(page.saved().seed,104000);
  assert.equal(page.elements.get('resetDialog').open,false);
  assert.equal(page.elements.get('mobileCargoCount').textContent,'0 / 20');
});

test('타이틀 진입은 현재 실시간 저장을 변경하지 않는다', () => {
  const page=launchApp();
  assert.equal(page.elements.get('titleScreen').open,true);
  const before=page.saved();
  page.elements.get('titleStart').dispatch('click');
  assert.equal(page.elements.get('titleScreen').open,false);
  assert.deepEqual(page.saved(),before);
  const reloaded=launchApp(undefined,[...page.storage]);
  assert.equal(reloaded.elements.get('titleScreen').open,true);
  reloaded.elements.get('titleStart').dispatch('click');
  assert.deepEqual(reloaded.saved(),before);
});
test('승인한 상품 이미지 12종과 UI 아트 파일은 정적 로컬 자산이다', () => {
  for(const product of Core.PRODUCTS){
    const data=fs.readFileSync(path.join(root,'art-'+product.id+'.webp'));
    assert.equal(data.subarray(0,4).toString(),'RIFF');
    assert.equal(data.subarray(8,12).toString(),'WEBP');
  }
  for(const name of ['harbor','logo','start','shop']) assert.ok(fs.statSync(path.join(root,'art-'+name+'.webp')).size>1000);
  for(const name of ['market','cargo','move','contracts','more','coin','ship','growth','scale']) assert.match(fs.readFileSync(path.join(root,'art-'+name+'.svg'),'utf8'),/^<svg/);
  const page=launchApp();
  assert.equal(page.elements.get('marketList').children.length,12);
  for(const card of page.elements.get('marketList').children){
    assert.match(card.innerHTML,/art-product-list.*src="art-[a-z]+\.webp"/);
    assert.match(card.innerHTML,/art-product-detail.*src="art-[a-z]+\.webp"/);
  }
  assert.ok(html.includes('href="merchant-theme.css"'));
});
