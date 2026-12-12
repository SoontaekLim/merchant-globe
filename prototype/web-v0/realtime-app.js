(function () {
  'use strict';

  const { GameV091: Game, CITIES, PRODUCTS, INTEL_LEVELS, TRANSPORT_LEVELS } = window.MerchantGlobeCore;
  const TradeUX = window.MerchantGlobeTradeUX;
  const Realtime = window.MerchantGlobeRealtime;
  const MarketDecision = window.MerchantGlobeMarketDecision;
  const RemoteComparison = window.MerchantGlobeRemoteComparison;
  const EventContext = window.MerchantGlobeEventContext;
  const GrowthPlan = window.MerchantGlobeGrowthPlan;
  const SAVE_KEY = 'merchant-globe.realtime.save.v0.9.1';
  const LEGACY_SAVE_KEY = 'merchant-globe.realtime.save.v1';
  const el = (id) => document.getElementById(id);
  const money = (value) => '₩' + Math.round(Number(value) || 0).toLocaleString('ko-KR');
  const signed = (value) => (Math.round(value) >= 0 ? '+' : '-') + money(Math.abs(Math.round(value)));
  const pct = (value) => (value >= 0 ? '+' : '') + Number(value).toFixed(1) + '%';
  const formatSeconds = (ms) => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(seconds / 60) + '분 ' + String(seconds % 60).padStart(2, '0') + '초';
  };
  const escapeText = (input) => String(input).replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  const MOBILE_VIEWS = ['market', 'cargo', 'move', 'contracts', 'more'];
  let mobileView = 'market';
  let selectedProductId = null;
  let selectedMarketCity = null;
  let marketListScroll = 0;
  let mobileToastTimer = null;
  let pendingReset = null;
  let resetTrigger = null;
  let session = null;
  let selectedIntelCity = 'busan';
  let plannedCityId = null;
  let quantityMode = 'preset_5';
  let saveEnabled = true;
  let catchingUp = false;
  const CATCH_UP_TICKS = 250;
  const cargoQty = Object.create(null);

  function isMobile() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches;
  }

  function selectView(view, scroll = true) {
    if (!MOBILE_VIEWS.includes(view)) return;
    mobileView = view;
    el('gameShell').dataset.mobileView = view;
    for (const name of MOBILE_VIEWS) {
      const button = el('nav-' + name);
      if (name === view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (scroll && isMobile()) el('gameContent').scrollTop = 0;
  }

  function selectProduct(productId) {
    const mobile = isMobile();
    const content = el('gameContent');
    if (mobile && productId && !selectedProductId) marketListScroll = content.scrollTop;
    selectedProductId = productId;
    selectedMarketCity = productId ? session.game.cityId : null;
    renderMarket();
    if (mobile) {
      content.scrollTop = productId ? 0 : marketListScroll;
      if (productId) el('marketBack').focus({ preventScroll: true });
    }
  }

  function notify(text, error = false) {
    const node = el('toast');
    node.textContent = text;
    node.className = 'toast show' + (error ? ' error' : '');
    if (typeof window.clearTimeout === 'function' && mobileToastTimer !== null) {
      window.clearTimeout(mobileToastTimer);
      mobileToastTimer = null;
    }
    // Mobile feedback must not cover the last trade controls indefinitely.
    // Persistent restore/recovery errors remain in the HUD and save status.
    if (isMobile() && typeof window.setTimeout === 'function') {
      mobileToastTimer = window.setTimeout(() => {
        node.className = 'toast';
        node.textContent = '';
        mobileToastTimer = null;
      }, error ? 9000 : 5000);
    }
  }

  function store(silent = true) {
    if (!saveEnabled || !session) return false;
    if (session.pendingSave) {
      el('saveStatus').textContent = '저장 행동 복구 중';
      return false;
    }
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(session.toSave()));
      el('saveStatus').textContent = '자동저장됨';
      if (!silent) notify(catchingUp ? '현재까지의 오프라인 복구 진행을 저장했습니다.' : '현재 실시간 진행 상태를 저장했습니다.');
      return true;
    } catch (error) {
      el('saveStatus').textContent = '저장 오류';
      if (!silent) notify('저장 실패: ' + error.message, true);
      return false;
    }
  }

  function createNewSession(speed) {
    const now = Date.now();
    return new Realtime.RealtimeSession({
      GameClass: Game, seed: now, startedAtMs: now, msPerDay: speed
    });
  }

  function buildNewSession(speed, prepared = createNewSession(speed)) {
    session = prepared;
    catchingUp = false;
    selectedProductId = null;
    selectedMarketCity = null;
    marketListScroll = 0;
    selectView('market', true);
    selectedIntelCity = 'busan';
    plannedCityId = null;
    quantityMode = 'preset_5';
    el('marketSort').value = 'default';
    el('compareProduct').value = PRODUCTS[0].id;
    el('compareMode').value = 'buy';
    el('compareQty').value = '1';
    el('tradeQty').value = '5';
    el('keepTravelCost').checked = true;
    el('speedSelect').value = String(speed);
    Object.keys(cargoQty).forEach((key) => delete cargoQty[key]);
  }

  function restore() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) {
        if (localStorage.getItem(LEGACY_SAVE_KEY)) notify('0.9.0 이전 저장은 보존했습니다. 0.9.1 경제는 새 게임으로 시작합니다.');
        return false;
      }
      const now = Date.now();
      session = Realtime.restoreSave(JSON.parse(raw), Game, now, { catchUpTicks: CATCH_UP_TICKS });
      catchingUp = session.recoveryTargetMs !== null;
      el('speedSelect').value = String(session.msPerDay);
      return true;
    } catch (error) {
      saveEnabled = false;
      el('saveStatus').textContent = '복원 실패 · 저장 보존';
      notify('실시간 저장을 복구하지 못했습니다. 저장 데이터는 지우지 않았습니다. 새 게임을 선택하면 다시 시작합니다. (' + error.message + ')', true);
      return false;
    }
  }

  function renderClock() {
    if (!session) return;
    const game = session.game;
    el('speedSelect').value = String(session.msPerDay);
    el('speedSelect').disabled = catchingUp;
    el('exportBtn').disabled = catchingUp;
    el('day').textContent = 'Day ' + game.day + ' · 무제한';
    el('nextTick').textContent = '다음 시장 갱신 ' + formatSeconds(session.nextTickAtMs() - session.nowMs);
    const place = CITIES[game.cityId];
    const transit = session.transit;
    el('currentCity').textContent = transit ? place.name + ' → ' + CITIES[transit.to].name : place.name;
    el('cityDetail').textContent = transit ? '운송 중 · 현지 거래 불가' : place.country;
    el('cash').textContent = money(game.cash);
    el('assets').textContent = money(game.totalAssets());
    el('mobileAssets').textContent = el('assets').textContent;
    el('mobileCargoCount').textContent = game.cargoUsed() + ' / ' + game.capacity;
    el('gameShell').dataset.recovery = String(catchingUp);
    el('gameShell').dataset.transit = String(Boolean(transit));
    el('clockState').textContent = catchingUp ? '오프라인 시장 복구 중'
      : transit ? '운송 중 — 경제는 계속 진행됩니다' : '거래하지 않아도 경제는 흐릅니다';
    el('clockDescription').textContent = catchingUp
      ? '미반영 경제 시간 약 ' + Math.ceil(Math.max(0, session.recoveryTargetMs - session.nowMs) / session.msPerDay) +
        '일 · 안전하게 나누어 정산 중입니다. 완료 후 거래할 수 있습니다.'
      : '현재 속도: 현실 ' + formatSeconds(session.msPerDay) +
        '마다 게임 1일 · 시장 가격·재고·이벤트 자동 변동';
    const panel = el('transitPanel');
    panel.hidden = !transit;
    if (transit) {
      el('transitTitle').textContent = CITIES[transit.from].name + ' → ' + CITIES[transit.to].name +
        ' · ' + transit.days + '일 / ' + money(transit.cost);
      el('transitCountdown').textContent = '도착까지 ' + formatSeconds(session.remainingMs());
      const duration = transit.arriveAtMs - transit.departedAtMs;
      const passed = session.nowMs - transit.departedAtMs;
      el('transitBar').style.width = Math.max(0, Math.min(100, passed / duration * 100)) + '%';
    }
    el('liveNotice').textContent = catchingUp
      ? '오프라인 경과를 분할 복원하고 있습니다. 현금·화물·시장 정보를 모두 복구한 뒤 거래가 열립니다.'
      : transit
        ? '운송 중에는 시장 거래·업그레이드가 잠깁니다. 귀환 전에도 시세는 변동합니다.'
        : '자동 시장 갱신 · 오프라인 진행 반영';
  }

  function act(type, data) {
    const now = Date.now();
    if (!sync(now)) {
      notify('오프라인 경제 정산이 끝난 뒤 거래할 수 있습니다.', true);
      return null;
    }
    try {
      let reserveCost = null;
      let adjusted = false;
      if (type === 'buy' && data.control === 'reserve_max_buy') {
        const game = session.game;
        if (session.transit || data.originCityId !== game.cityId || data.destinationId !== plannedCityId) {
          throw new Error('시장 또는 예정 항로가 변경되었습니다. 새 견적을 확인하세요.');
        }
        const route = game.routeInfo(game.cityId, data.destinationId);
        if (!route) throw new Error('이동 가능한 예정 항로가 없습니다.');
        reserveCost = route.cost;
        // The click may cross an economic tick. Requote after sync at the
        // exact timestamp used by perform(), without increasing the shown qty.
        const safeMax = TradeUX.maxBuyWithinBudget(game, data.productId, game.cash - reserveCost);
        const qty = Math.min(data.qty, safeMax);
        if (qty < 1) throw new Error('현재 시세와 이동비로는 이동비를 확보하며 매입할 수 없습니다.');
        adjusted = qty !== data.qty;
        data = { ...data, qty };
      }
      const result = session.perform(type, data, now);
      store();
      render();
      if (type === 'buy') notify(PRODUCTS.find((p) => p.id === data.productId).name +
        ' ' + result.qty + '개 매입 ' + money(result.total) + ' · 현금 ' + money(session.game.cash) +
        (reserveCost === null ? '' : ' · 현재 이동비 ' + money(reserveCost) + ' 확보') +
        (adjusted ? ' · 최신 견적으로 수량 조정' : ''));
      if (type === 'sell') notify(PRODUCTS.find((p) => p.id === data.productId).name +
        ' ' + data.qty + '개 판매 ' + money(result.revenue) +
        ' · 실현손익 ' + signed(result.profit) + ' · 현금 ' + money(session.game.cash));
      if (type === 'startTravel') notify(CITIES[result.to].name + ' 출발 · 도착까지 ' + formatSeconds(session.remainingMs()));
      if (type === 'upgradeCargo') notify('화물칸 ' + result.capacity + '칸으로 확장했습니다.');
      if (type === 'upgradeIntel') notify('정보망 Lv.' + result.level + '로 확장했습니다.');
      if (type === 'upgradeTransport') notify('물류 효율 Lv.' + result.level + ' · 운송비 ' + result.discount + '% 절감');
      if (type === 'setSpeed') notify('시간 속도가 ' + formatSeconds(result.msPerDay) +
        '/일로 변경됐습니다. 현재 게임과 운송 진행을 유지합니다.');
      return result;
    } catch (error) {
      notify(error.message || '거래할 수 없습니다.', true);
      render();
      return null;
    }
  }

  function drawQtyPresets() {
    const requested = TradeUX.normalizeQuantity(el('tradeQty').value);
    document.querySelectorAll('.quantity-preset').forEach((button) => {
      const active = quantityMode === 'preset_' + button.dataset.qty && Number(button.dataset.qty) === requested;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    return requested;
  }

  function renderRouteBudget() {
    const game = session.game;
    const select = el('routeBudgetCity');
    const routes = Object.keys(CITIES).filter((id) => id !== game.cityId)
      .map((id) => ({ id, route: game.routeInfo(game.cityId, id) }))
      .filter((item) => item.route)
      .sort((a, b) => a.route.cost - b.route.cost);
    if (!routes.some((item) => item.id === plannedCityId)) plannedCityId = routes[0] ? routes[0].id : null;
    select.replaceChildren();
    for (const item of routes) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = CITIES[item.id].name + ' · ' + money(item.route.cost);
      select.appendChild(option);
    }
    if (plannedCityId) select.value = plannedCityId;
    select.disabled = Boolean(session.transit) || catchingUp;
    const active = routes.find((item) => item.id === plannedCityId);
    if (!active) return;
    const budget = game.cash - active.route.cost;
    el('routeBudgetSummary').textContent = '현재 현금 ' + money(game.cash) +
      ' · 이동비 ' + money(active.route.cost) +
      ' → 이동비 제외 예산 ' + money(Math.max(0, budget)) +
      (budget < 0 ? ' (이동비 부족 ' + money(-budget) + ')' : '');
  }

  function eventContextHtml(rows, emptyText = '') {
    if (!rows.length) return emptyText ? '<p class="rt-quote">' + escapeText(emptyText) + '</p>' : '';
    return '<div class="rt-event-context">' + rows.map(row =>
      '<div><strong>' + escapeText(row.label) + '</strong>' +
      (row.timing ? '<span>' + escapeText(row.timing) + '</span>' : '') +
      (row.observation ? '<span>' + escapeText(row.observation) + '</span>' : '') +
      '</div>').join('') + '</div>';
  }

  // Art is presentation only. The id is from the trusted static PRODUCTS list.
  function productArt(productId, variant) {
    return '<img class="art-product art-product-' + variant + '" src="art-' + escapeText(productId) +
      '.webp" alt="" width="' + (variant === 'detail' ? 96 : 48) +
      '" height="' + (variant === 'detail' ? 96 : 48) + '" draggable="false" />';
  }

  function renderMarket() {
    const game = session.game;
    if (session.transit || catchingUp || selectedMarketCity !== game.cityId) selectedProductId = null;
    el('gameShell').dataset.productSelected = String(Boolean(selectedProductId));
    el('marketBack').hidden = !selectedProductId;
    el('marketCity').textContent = CITIES[game.cityId].name;
    el('marketSummary').textContent = CITIES[game.cityId].summary;
    renderRouteBudget();
    const body = el('marketList');
    body.replaceChildren();
    const requested = drawQtyPresets();
    if (session.transit || catchingUp) {
      body.innerHTML = '<p class="rt-disabled-note">' +
        (catchingUp ? '오프라인 경과를 복구하고 있습니다. 완료 후 현재 시세로 거래할 수 있습니다.'
          : '운송 중에는 현재 도시 시장을 이용할 수 없습니다. 도착 후 새로운 시세로 거래하세요.') +
        '</p>';
      return;
    }
    const keepCost = el('keepTravelCost').checked;
    const renderedCityId = game.cityId;
    const reserveDestinationId = plannedCityId;
    const sortMode = el('marketSort').value;
    const sortHelp = {
      default: '상품 기본 순서 · 현지 관측 기록은 매입 추천이 아닙니다.',
      'range-low': '최근 7게임일 중 최소 3일 관측한 상품만 비교 · 저가권도 수익을 보장하지 않습니다.',
      'day-drop': '어제와 오늘을 모두 관측한 상품만 비교 · 하락세가 계속된다는 뜻은 아닙니다.'
    };
    el('marketSortHelp').textContent = sortHelp[sortMode] || sortHelp.default;
    const productRows = MarketDecision.sortRows(
      PRODUCTS.map((product) => ({ product, trend: session.localMarketTrend(product.id) })),
      sortMode
    );
    const rumors = game.marketRumors();
    productRows.forEach(({ product, trend }) => {
      const localEvents = EventContext.forMarket(rumors, game.cityId, product.id, game.day);
      const info = game.marketInfo(game.cityId, product.id);
      const item = game.inventory[product.id];
      const baseline = product.basePrice * CITIES[game.cityId].modifiers[product.id];
      const deviation = 100 * (info.price / baseline - 1);
      const band = MarketDecision.signal(trend);
      const trendChange = trend ? trend.previousDayPercent : null;
      const trendLabel = trendChange == null
        ? '전일 현지 관측 없음 · 시세 변화 기록 수집 중'
        : '전일 관측 대비 ' + pct(trendChange) +
          ' · 최근 7게임일 관측 ' + trend.observedDays + '일 범위 ' +
          money(trend.minPrice) + '–' + money(trend.maxPrice);
      const trendClass = trendChange == null ? '' : trendChange > 0 ? 'positive' : trendChange < 0 ? 'negative' : '';
      const rate = item.qty ? 100 * (info.price * game.freshnessMultiplier(product.id) / item.avgCost - 1) : null;
      const quote = TradeUX.quote(game, product.id, requested);
      const plan = TradeUX.tradeBudget(game, product.id, requested, plannedCityId);
      const max = keepCost ? plan.maxWithTransport : plan.maxWithoutTransport;
      const maxQuote = max ? TradeUX.quote(game, product.id, max).buy : null;
      const all = item.qty ? TradeUX.quote(game, product.id, item.qty).sell : null;
      const goBalance = (cash) => {
        const route = game.routeInfo(game.cityId, plannedCityId);
        const result = cash - route.cost;
        return result >= 0 ? CITIES[plannedCityId].name + ' 이동 후 ' + money(result)
          : '이동비 부족 ' + money(-result);
      };
      const card = document.createElement('article');
      card.className = 'rt-product-card' + (selectedProductId === product.id ? ' rt-product-selected' : '');
      card.innerHTML =
        '<button class="rt-mobile-product rt-mobile-only" type="button" id="mobile-product-' + product.id +
        '" aria-expanded="' + String(selectedProductId === product.id) + '">' +
        productArt(product.id, 'list') +
        '<span class="rt-mobile-product-name"><strong>' + escapeText(product.name) + '</strong><small>보유 ' + item.qty + '개</small></span>' +
        '<span class="rt-mobile-product-price"><strong>' + money(info.price) + '</strong><small class="' + trendClass + '">' +
        (trendChange == null ? '전일 기록 없음' : pct(trendChange)) + '</small></span><span aria-hidden="true">›</span></button>' +
        '<div class="rt-product-detail"><div class="rt-product-head">' + productArt(product.id, 'detail') + '<div class="rt-product-identity"><strong>' + escapeText(product.name) + '</strong>' +
        '<small>화물 ' + (product.cargoSize || 1) + '칸 · ' + escapeText(product.traitLabel) + '</small></div>' +
        '<div class="rt-product-price"><strong>' + money(info.price) + '</strong><small class="' +
        (deviation >= 0 ? 'positive' : 'negative') + '">기준가 대비 ' + pct(deviation) + '</small></div></div>' +
        '<div class="rt-metrics"><span>재고 <strong>' + Math.floor(info.stock) + '</strong></span>' +
        '<span>수요 <strong>' + escapeText(info.demandLabel) + '</strong></span>' +
        '<span>보유 <strong>' + item.qty + '</strong></span>' +
        '<span>평균 매입 <strong>' + (item.qty ? money(item.avgCost) : '—') + '</strong></span>' +
        '<span>보유 손익 <strong class="' + (rate == null ? '' : rate >= 0 ? 'positive' : 'negative') +
        '">' + (rate == null ? '—' : pct(rate)) + '</strong></span></div>' +
        '<div class="rt-local-trend ' + trendClass + '" aria-label="최근 현지 시세 관측">' +
        '<span>현지 기록</span> ' + escapeText(trendLabel) + '</div>' +
        '<div class="rt-price-position"><span>' + escapeText(band.label) + '</span>' +
        (band.eligible ? '<div class="rt-price-position-track" aria-hidden="true"><i style="left:' +
          band.position.toFixed(1) + '%"></i></div>' : '') + '</div>' +
        eventContextHtml(localEvents) +
        '<div class="rt-pair"><button class="rt-buy buy-button" type="button">매입 ' + requested + '개</button>' +
        '<button class="rt-max secondary-button" type="button">' +
        (keepCost ? '이동비 확보 ' : '최대 ') + max + '개</button></div>' +
        '<p class="rt-quote rt-buy-quote">' +
        (quote.buy.allowed ? '매입 ' + money(quote.buy.total) + ' → 현금 ' +
          money(plan.buy.cashAfter) + ' · ' + goBalance(plan.buy.cashAfter) :
          '매입 불가 · ' + escapeText(quote.buy.reason || '수량 부족')) +
        '</p><p class="rt-quote">' +
        (maxQuote ? '최대 ' + max + '개 ' + money(maxQuote.total) + ' → ' +
          goBalance(game.cash - maxQuote.total) : '최대 매입 불가') +
        '</p><div class="rt-pair"><button class="rt-sell sell-button" type="button">판매 ' + requested + '개</button>' +
        '<button class="rt-sell-all secondary-button" type="button">전량 ' + item.qty + '개</button></div>' +
        '<p class="rt-quote">' +
        (quote.sell.allowed ? '판매 ' + money(quote.sell.revenue) + ' · 실현손익 ' +
          signed(quote.sell.profit) + ' → 현금 ' + money(plan.sell.cashAfter) :
          '선택 판매 불가 · 보유량 ' + item.qty + '개') +
        '</p><p class="rt-quote">' +
        (all ? '전량 판매 후 ' + money(game.cash + all.revenue) +
          ' · ' + goBalance(game.cash + all.revenue) : '판매할 재고 없음') + '</p></div>';

      card.querySelector('.rt-mobile-product').addEventListener('click', () => selectProduct(product.id));
      const buy = card.querySelector('.rt-buy');
      const buyMax = card.querySelector('.rt-max');
      const sell = card.querySelector('.rt-sell');
      const sellAll = card.querySelector('.rt-sell-all');
      buy.disabled = !quote.buy.allowed;
      buyMax.disabled = max === 0;
      sell.disabled = !quote.sell.allowed;
      sellAll.disabled = item.qty === 0;
      buy.addEventListener('click', () => act('buy', { productId: product.id, qty: requested, surface: 'market', control: quantityMode }));
      buyMax.addEventListener('click', () => act('buy', {
        productId: product.id, qty: max, surface: 'market', control: keepCost ? 'reserve_max_buy' : 'max_buy',
        originCityId: renderedCityId, destinationId: reserveDestinationId
      }));
      sell.addEventListener('click', () => act('sell', { productId: product.id, qty: requested, surface: 'market', control: quantityMode }));
      sellAll.addEventListener('click', () => act('sell', { productId: product.id, qty: item.qty, surface: 'market', control: 'sell_all' }));
      body.appendChild(card);
    });
  }

  function renderCargo() {
    const game = session.game;
    const used = game.cargoUsed();
    el('cargoCount').textContent = used + ' / ' + game.capacity;
    el('cargoBar').style.width = Math.min(100, used * 100 / game.capacity) + '%';
    el('upgradeCost').textContent = money(game.cargoUpgradeCost());
    el('upgradeCargoBtn').disabled = Boolean(session.transit) || catchingUp || game.cash < game.cargoUpgradeCost();
    const body = el('inventoryList');
    body.replaceChildren();
    const owned = PRODUCTS.filter((product) => game.inventory[product.id].qty > 0);
    if (!owned.length) {
      body.innerHTML = '<p class="empty-state">보유한 상품이 없습니다.</p>';
      return;
    }
    for (const product of owned) {
      const item = game.inventory[product.id];
      const card = document.createElement('div');
      card.className = 'cargo-item';
      const value = game.price(game.cityId, product.id) * game.freshnessMultiplier(product.id);
      const diff = 100 * (value / item.avgCost - 1);
      const startingQty = Math.min(item.qty, cargoQty[product.id] || 1);
      card.innerHTML =
        '<div class="cargo-item-heading">' + productArt(product.id, 'cargo') + '<div><strong>' + escapeText(product.name) + ' × ' + item.qty + '</strong>' +
        '<small>평균 ' + money(item.avgCost) + ' · 보유 손익 <span class="' + (diff >= 0 ? 'positive' : 'negative') + '">' +
        pct(diff) + '</span></small></div></div>' +
        '<div class="cargo-sale-form"><label class="cargo-qty-label">판매 수량 ' +
        '<input class="cargo-sale-qty" type="number" min="1" max="' + item.qty + '" step="1" value="' + startingQty + '" /></label>' +
        '<div class="cargo-sale-buttons"><button class="cargo-sell-selected sell-button" type="button">선택 판매</button>' +
        '<button class="cargo-sell-all secondary-button" type="button">전량 판매</button></div></div>' +
        '<p class="rt-quote rt-cargo-preview"></p>';
      const input = card.querySelector('input');
      const preview = card.querySelector('.rt-cargo-preview');
      const selected = card.querySelector('.cargo-sell-selected');
      const all = card.querySelector('.cargo-sell-all');
      function renderPreview() {
        const qty = TradeUX.normalizeQuantity(input.value);
        cargoQty[product.id] = qty;
        const selectedQuote = TradeUX.quote(game, product.id, qty).sell;
        const allQuote = TradeUX.quote(game, product.id, item.qty).sell;
        selected.disabled = Boolean(session.transit) || catchingUp || !selectedQuote.allowed;
        all.disabled = Boolean(session.transit) || catchingUp;
        selected.textContent = '선택 ' + qty + '개';
        all.textContent = '전량 ' + item.qty + '개';
        preview.textContent = selectedQuote.allowed
          ? '선택 판매 ' + money(selectedQuote.revenue) + ' · 실현손익 ' + signed(selectedQuote.profit) +
            ' · 판매 후 ' + money(game.cash + selectedQuote.revenue) +
            ' / 전량 판매 후 ' + money(game.cash + allQuote.revenue)
          : '선택 수량 초과 · 전량 판매 후 ' + money(game.cash + allQuote.revenue);
        if (catchingUp) preview.textContent = '오프라인 정산 중 판매 불가 · 복구 후 시세로 계산합니다.';
        else if (session.transit) preview.textContent = '운송 중 판매 불가 · 도착 후 시세로 계산합니다.';
      }
      input.addEventListener('input', renderPreview);
      input.addEventListener('change', () => {
        input.value = String(Math.min(item.qty, TradeUX.normalizeQuantity(input.value)));
        renderPreview();
      });
      selected.addEventListener('click', () => {
        const qty = TradeUX.normalizeQuantity(input.value);
        if (qty <= item.qty) act('sell', { productId: product.id, qty, surface: 'cargo', control: 'custom' });
      });
      all.addEventListener('click', () => act('sell', {
        productId: product.id, qty: game.inventory[product.id].qty, surface: 'cargo', control: 'sell_all'
      }));
      renderPreview();
      body.appendChild(card);
    }
  }

  function renderGrowth() {
    const game = session.game;
    const blocked = Boolean(session.transit) || catchingUp;
    const plan = GrowthPlan.plan(game, blocked ? null : plannedCityId, INTEL_LEVELS, TRANSPORT_LEVELS);
    const budget = item => {
      if (!item.budget) return '최고 단계';
      if (blocked) return '운송·복구 중 투자 불가';
      if (!item.budget.affordable) return '투자비 부족 ' + money(-item.budget.cashAfter);
      return '투자 후 현금 ' + money(item.budget.cashAfter) +
        (item.budget.afterRoute === null ? '' : item.budget.afterRoute < 0
          ? ' · 예정 항로비 부족 ' + money(-item.budget.afterRoute)
          : ' · 예정 항로비 차감 후 ' + money(item.budget.afterRoute));
    };
    el('growthContext').textContent = '현재 현금 ' + money(game.cash) +
      ' · 누적 성장 투자 ' + money(session.performanceTotals().investmentCost) +
      (plan.route ? ' · 예정 항로 ' + CITIES[plan.route.to].name + ' (' + money(plan.route.cost) + ')' : '');
    el('growthCargo').textContent = 'Lv.' + plan.cargo.level + ' · ' + plan.cargo.capacity + ' → ' + plan.cargo.nextCapacity + '칸';
    el('growthCargoBudget').textContent = budget(plan.cargo);
    el('growthIntel').textContent = 'Lv.' + game.intelLevel + ' · ' + (plan.intel.next
      ? plan.intel.current.coverage + ' → ' + plan.intel.next.coverage + '개 상품/도시 · 갱신 ' +
        (plan.intel.current.refreshDays === null ? '방문 기록' : plan.intel.current.refreshDays + '일') + ' → ' + plan.intel.next.refreshDays + '일'
      : '최고 단계 · ' + plan.intel.current.coverage + '개 상품/도시');
    el('growthIntelBudget').textContent = budget(plan.intel);
    const transport = plan.transport;
    el('growthTransport').textContent = 'Lv.' + transport.level + ' · 운송비 ' + transport.current.discount + '% 절감' +
      (transport.next ? ' → ' + transport.next.discount + '%' : ' · 최고 단계');
    el('growthTransportBudget').textContent = budget(transport);
    el('growthTransportEstimate').textContent = transport.nextRoute
      ? '예정 항로 ' + money(plan.route.cost) + ' → ' + money(transport.nextRoute.cost) +
        ' · 1회 절감 ' + money(transport.saving) +
        (transport.breakEvenTrips === null ? ' · 회수 횟수 계산 불가' : ' · 같은 비용 조건의 편도 ' + transport.breakEvenTrips + '회로 투자비 회수')
      : transport.next ? '예정 항로 선택 후 절감액을 비교합니다.' : '추가 물류 투자 없음';
    const button = el('upgradeTransportBtn');
    button.disabled = blocked || !transport.budget || !transport.budget.affordable;
    button.textContent = transport.next ? '투자 ' + money(transport.cost) : '최고 단계';
  }

  function renderRoutes() {
    const game = session.game;
    const body = el('routeList');
    body.replaceChildren();
    Object.keys(CITIES).filter((id) => id !== game.cityId).forEach((cityId) => {
      const route = game.routeInfo(game.cityId, cityId);
      if (!route) return;
      const button = document.createElement('button');
      button.className = 'route-button';
      button.type = 'button';
      button.disabled = Boolean(session.transit) || catchingUp || game.cash < route.cost;
      button.innerHTML = '<strong><img class="art-route-icon" src="art-ship.svg" alt="" /> ' + CITIES[cityId].name + '</strong>' +
        '<span class="route-cost">' + money(route.cost) + '</span>' +
        '<span>' + route.days + '일 · 도착까지 ' + formatSeconds(route.days * session.msPerDay) + '</span>';
      button.addEventListener('click', () => act('startTravel', { destinationId: cityId }));
      body.appendChild(button);
    });
  }

  function renderIntel() {
    const game = session.game;
    const level = game.intelLevelInfo();
    el('intelLevelText').textContent = level.name + ' Lv.' + game.intelLevel;
    const next = INTEL_LEVELS[game.intelLevel + 1];
    const button = el('upgradeIntelBtn');
    button.disabled = Boolean(session.transit) || catchingUp || !next || game.cash < game.intelUpgradeCost();
    button.textContent = next ? '확장 ' + money(game.intelUpgradeCost()) : '최고 단계';
    const dropdown = el('intelCity');
    dropdown.replaceChildren();
    Object.keys(CITIES).forEach((cityId) => {
      const option = document.createElement('option');
      option.value = cityId;
      option.textContent = CITIES[cityId].name;
      dropdown.appendChild(option);
    });
    if (!CITIES[selectedIntelCity]) selectedIntelCity = 'busan';
    dropdown.value = selectedIntelCity;
    const area = el('intelList');
    if (session.transit && selectedIntelCity === game.cityId) {
      area.textContent = '운송 중에는 출발 도시의 실시간 시세를 확인할 수 없습니다.';
      return;
    }
    const info = game.remoteIntel(selectedIntelCity);
    if (!info.entries.length) {
      area.textContent = '이 도시의 시세 정보가 없습니다. 방문하거나 정보망을 확장하세요.';
      return;
    }
    area.replaceChildren();
    const title = document.createElement('p');
    title.className = 'rt-intel-label';
    title.textContent = info.live ? '현재 도시 실시간 정보' : '방문 기록·정보망 시세 (과거 정보 포함)';
    area.appendChild(title);
    info.entries.forEach((row) => {
      const item = document.createElement('div');
      item.className = 'rt-intel-row';
      const product = PRODUCTS.find((p) => p.id === row.productId);
      item.textContent = product.name + ' · ' + money(row.price) +
        (info.live ? ' · 지금' : ' · ' + row.age + '일 전') +
        ' · ' + (row.trend === 'up' ? '↗' : row.trend === 'down' ? '↘' : '→');
      area.appendChild(item);
    });
  }

  function renderRemoteComparison() {
    const game = session.game;
    const productSelect = el('compareProduct');
    const modeSelect = el('compareMode');
    const qtyInput = el('compareQty');
    const summary = el('compareSummary');
    const area = el('remoteCompareList');
    const localContext = el('compareLocalEvents');
    area.innerHTML = '';
    localContext.innerHTML = '';
    const blocked = Boolean(session.transit) || catchingUp;
    productSelect.disabled = modeSelect.disabled = qtyInput.disabled = blocked;
    if (blocked) {
      summary.textContent = catchingUp ? '오프라인 복구 완료 후 비교할 수 있습니다.' : '운송 중에는 출발 도시를 기준으로 비교할 수 없습니다.';
      return;
    }
    const product = PRODUCTS.find(p => p.id === productSelect.value) || PRODUCTS[0];
    const mode = modeSelect.value === 'held' ? 'held' : 'buy';
    const result = RemoteComparison.compare(game, Object.keys(CITIES), product.id, qtyInput.value, mode, TradeUX);
    summary.textContent = CITIES[game.cityId].name + ' · ' + product.name + ' ' + result.qty + '개 · ' +
      (result.basis === null ? result.reason : (mode === 'buy' ? '현재 매입 견적 ' : '보유 평균 매입원가 ') + money(result.basis));
    const rumors = game.marketRumors();
    localContext.innerHTML = eventContextHtml(
      EventContext.forMarket(rumors, game.cityId, product.id, game.day), '현지 공개 사건 없음');
    area.innerHTML = result.rows.map(row => {
      const events = EventContext.forMarket(rumors, row.cityId, product.id, game.day, row.days, row.capturedDay);
      const known = row.observedPrice !== null;
      const available = result.basis !== null && row.affordable;
      return '<article class="rt-product-card rt-compare-card"><strong>' + escapeText(CITIES[row.cityId].name) + '</strong>' +
        '<p class="rt-quote">운송비 ' + money(row.cost) + ' · ' + row.days + '게임일</p>' +
        '<p class="rt-quote">' + (known
          ? '관측 시세 ' + money(row.observedPrice) + '/개 · Day ' + row.capturedDay + ' (' + row.age + '일 전) · 도착 시 기록 ' + row.arrivalAge + '일 경과'
          : '미확인 시세 · 방문 또는 정보망 확장 필요') + '</p>' +
        (product.trait === 'perishable' && result.basis !== null
          ? '<p class="rt-quote">도착 예상 신선도 ' + Math.round(row.quality * 100) + '%</p>' : '') +
        '<p class="rt-quote">' + (!available ? (result.reason ? escapeText(result.reason) : '이동비 부족') :
          !known ? '손익 추정 불가' : '관측가 기준 추정 판매액 ' + money(row.revenue)) + '</p>' +
        (row.net === null ? '' : '<p class="rt-quote">운송비 차감 추정 손익 <strong class="' +
          (row.net >= 0 ? 'positive' : 'negative') + '">' + signed(row.net) +
          '</strong> · 이동 1일당 ' + signed(row.netPerDay) + '</p>') +
        eventContextHtml(events, '현재 공개된 해당 상품 사건 없음') + '</article>';
    }).join('');
  }

  function renderPerformanceHistory() {
    const period = el('performancePeriod').value === 'week' ? 'week' : 'day';
    const rows = session.recentPerformance(period, period === 'day' ? 14 : 8);
    const container = el('performanceHistory');
    container.replaceChildren();
    rows.slice().reverse().forEach((item) => {
      const line = document.createElement('div');
      line.className = 'rt-history-row';
      const label = document.createElement('strong');
      label.className = 'rt-history-period';
      label.textContent = period === 'day'
        ? 'Day ' + item.index
        : item.index + '주차 · Day ' + item.startDay + '–' + item.endDay;
      const details = document.createElement('span');
      details.className = 'rt-history-detail';
      details.textContent = '판매손익 ' + signed(item.realizedProfit) +
        ' · 운송 ' + money(item.transportCost) +
        ' · 투자 ' + money(item.investmentCost) +
        ' · 매입/판매 ' + item.buys + '/' + item.sells + '회';
      const net = document.createElement('strong');
      net.className = 'rt-history-net ' + (item.netProfit >= 0 ? 'positive' : 'negative');
      net.textContent = signed(item.netProfit);
      line.append(label, details, net);
      container.appendChild(line);
    });
  }

  function renderEventsAndLog() {
    const game = session.game;
    const events = game.marketRumors();
    const routes = game.routeNotices();
    const body = el('eventList');
    body.replaceChildren();
    const notices = events.map((event) => ({
      title: event.precision === 'partial'
        ? CITIES[event.cityId].name + ' ' + game.getProduct(event.productId).name + ' 시장 보고'
        : event.title,
      detail: event.description, productId: event.productId
    })).concat(routes.map((event) => ({
      title: event.title, detail: event.description
    })));
    if (!notices.length) body.innerHTML = '<p class="empty-state">현재 알려진 시장 사건이 없습니다.</p>';
    notices.slice(-8).reverse().forEach((event) => {
      const element = document.createElement('div');
      element.className = 'event-row';
      element.innerHTML = '<strong>' + escapeText(event.title) + '</strong><span>' + escapeText(event.detail) + '</span>';
      if (!session.transit && !catchingUp && PRODUCTS.some(p => p.id === event.productId)) {
        const compareButton = document.createElement('button');
        compareButton.className = 'secondary-button rt-event-compare';
        compareButton.type = 'button';
        compareButton.textContent = '이 상품 비교';
        compareButton.addEventListener('click', () => {
          if (session.transit || catchingUp) return;
          const select = el('compareProduct');
          select.value = event.productId;
          selectView('more', false);
          renderRemoteComparison();
          if (typeof select.focus === 'function') select.focus();
        });
        element.appendChild(compareButton);
      }
      body.appendChild(element);
    });

    const stats = game.stats;
    const totals = session.performanceTotals();
    el('performance').textContent = '매입 ' + stats.buys + '회 · 판매 ' + stats.sells +
      '회 · 이동 ' + stats.trips + '회 · 판매 실현손익 ' + signed(totals.realizedProfit) +
      ' · 운송비 ' + money(totals.transportCost) +
      ' · 성장 투자비 ' + money(totals.investmentCost) +
      ' · 비용 차감 후 실현손익 ' + signed(totals.netProfit) +
      ' · 압축된 옛 행동 ' + session.archivedActions + '건';
    renderPerformanceHistory();
    const log = el('tradeLog');
    log.replaceChildren();
    game.logs.slice(0, 10).forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'log-row';
      row.textContent = 'Day ' + entry.day + ' · ' + entry.text;
      log.appendChild(row);
    });
  }

  function render() {
    renderClock();
    renderMarket();
    renderCargo();
    renderRoutes();
    renderIntel();
    renderRemoteComparison();
    renderGrowth();
    renderEventsAndLog();
  }

  function sync(now = Date.now(), manualSave = false) {
    try {
      const wasCatchingUp = catchingUp;
      const progress = session.advanceTowards(now, CATCH_UP_TICKS);
      catchingUp = !progress.complete;
      if (progress.ticks || progress.arrived || catchingUp || wasCatchingUp || manualSave) {
        store(!manualSave);
        render();
        if (!manualSave && wasCatchingUp && !catchingUp) {
          notify('오프라인 경제 복원이 완료됐습니다. 거래를 재개할 수 있습니다.');
        } else if (progress.arrived && !catchingUp) {
          notify(CITIES[session.game.cityId].name + ' 도착! 이제 거래할 수 있습니다.');
        }
      } else {
        renderClock();
      }
      return !catchingUp;
    } catch (error) {
      catchingUp = true;
      render();
      el('liveNotice').textContent = '오프라인 복구 오류: ' + error.message;
      el('saveStatus').textContent = '진행 일시 중단';
      return false;
    }
  }

  function exportLog() {
    if (!sync()) {
      notify('오프라인 경제 복원이 끝난 뒤 플레이 기록을 내보낼 수 있습니다.', true);
      return;
    }
    try {
      const game = session.game;
      // Telemetry export is intentionally not a restorable checkpoint:
      // copying the full state would leak private remote market prices.
      const payload = {
        exportVersion: 2, exportedAt: new Date().toISOString(),
        session: {
          seed: session.seed, startedAtMs: session.startedAtMs,
          observedAtMs: session.nowMs,
          msPerDay: session.initialMsPerDay, activeMsPerDay: session.msPerDay,
          archivedActionCount: session.archivedActions,
          lastCheckpointDay: session.checkpoint?.economy.day ?? null,
          recentActions: session.actions
        },
        summary: {
          transportUpgradeLevel: game.transportUpgradeLevel,
          economicDay: game.day, cityId: game.cityId,
          transit: session.transit, cash: game.cash,
          totalAssets: game.totalAssets(), cargoUsed: game.cargoUsed(),
          inventory: game.inventory, stats: game.stats,
          performance: session.performanceTotals()
        },
        recentDailyPerformance: session.recentPerformance('day', 14),
        recentWeeklyPerformance: session.recentPerformance('week', 8)
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'merchant-globe-realtime-' + String(session.seed).replace(/[^0-9a-zA-Z_-]/g, '_') + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      notify('실시간 플레이 기록 JSON을 내보냈습니다.');
    } catch (error) {
      notify('내보내기 오류: ' + error.message, true);
    }
  }

  for (const view of MOBILE_VIEWS) el('nav-' + view).addEventListener('click', () => selectView(view));
  el('marketBack').addEventListener('click', () => {
    const previous = selectedProductId;
    selectProduct(null);
    if (isMobile() && previous) {
      const button = el('mobile-product-' + previous);
      if (button) button.focus({ preventScroll: true });
    }
  });
  selectView('market', false);

  for (const product of PRODUCTS) {
    const option = document.createElement('option');
    option.value = product.id;
    option.textContent = product.name;
    el('compareProduct').appendChild(option);
  }
  el('compareProduct').value = PRODUCTS[0].id;
  el('compareMode').value = 'buy';
  el('compareQty').value = '1';
  el('compareProduct').addEventListener('change', renderRemoteComparison);
  el('compareMode').addEventListener('change', renderRemoteComparison);
  el('compareQty').addEventListener('input', renderRemoteComparison);
  el('performancePeriod').addEventListener('change', renderPerformanceHistory);
  el('speedSelect').addEventListener('change', () => {
    const nextSpeed = Number(el('speedSelect').value);
    act('setSpeed', { msPerDay: nextSpeed });
  });
  el('tradeQty').addEventListener('input', () => { quantityMode = 'custom'; renderMarket(); });
  document.querySelectorAll('.quantity-preset').forEach((button) => {
    button.addEventListener('click', () => {
      el('tradeQty').value = button.dataset.qty;
      quantityMode = 'preset_' + button.dataset.qty;
      renderMarket();
    });
  });
  el('keepTravelCost').addEventListener('change', renderMarket);
  el('marketSort').addEventListener('change', renderMarket);
  el('routeBudgetCity').addEventListener('change', () => {
    plannedCityId = el('routeBudgetCity').value;
    renderMarket();
    renderGrowth();
  });
  el('intelCity').addEventListener('change', () => {
    selectedIntelCity = el('intelCity').value;
    renderIntel();
  });
  el('upgradeCargoBtn').addEventListener('click', () => act('upgradeCargo', {}));
  el('upgradeTransportBtn').addEventListener('click', () => act('upgradeTransport', {}));
  el('upgradeIntelBtn').addEventListener('click', () => act('upgradeIntel', {}));
  el('saveBtn').addEventListener('click', () => sync(Date.now(), true));
  el('exportBtn').addEventListener('click', exportLog);
  function requestReset(mode, trigger) {
    const dialog = el('resetDialog');
    if (pendingReset || dialog.open) return;
    pendingReset = mode;
    resetTrigger = trigger;
    el('resetTitle').textContent = mode === 'delete' ? '저장 초기화' : '새 게임 시작';
    el('resetDescription').textContent = mode === 'delete'
      ? '현재 0.9.1 실시간 저장을 초기화하고 새 게임으로 교체합니다.'
      : '현재 실시간 게임 진행을 덮어쓰고 새로 시작합니다.';
    el('resetConfirmBtn').textContent = mode === 'delete' ? '초기화하고 시작' : '새로 시작';
    el('resetError').hidden = true;
    el('resetError').textContent = '';
    dialog.showModal();
  }

  function closeReset(restoreFocus = true) {
    const trigger = resetTrigger;
    pendingReset = null;
    resetTrigger = null;
    el('resetDialog').close();
    if (restoreFocus && trigger && typeof trigger.focus === 'function') trigger.focus({ preventScroll: true });
  }

  function confirmReset() {
    if (!pendingReset || !el('resetDialog').open) return;
    const mode = pendingReset;
    const speed = session.msPerDay;
    let next;
    try {
      // Prepare and atomically replace only the current save key. Never
      // delete the old save first: quota/security failure must preserve it.
      next = createNewSession(speed);
      const serialized = JSON.stringify(next.toSave());
      localStorage.setItem(SAVE_KEY, serialized);
    } catch (error) {
      el('resetError').textContent = '새 게임을 저장하지 못했습니다. 기존 진행은 유지됩니다. (' + error.message + ')';
      el('resetError').hidden = false;
      return;
    }
    saveEnabled = true;
    buildNewSession(speed, next);
    el('saveStatus').textContent = '자동저장됨';
    closeReset(false);
    render();
    if (isMobile()) {
      el('gameContent').scrollTop = 0;
      el('gameContent').focus({ preventScroll: true });
    } else if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    notify(mode === 'delete' ? '실시간 저장을 초기화하고 새 게임을 시작했습니다.' : '새로운 실시간 무역을 시작했습니다.');
  }

  el('newGameBtn').addEventListener('click', () => requestReset('new', el('newGameBtn')));
  el('deleteSaveBtn').addEventListener('click', () => requestReset('delete', el('deleteSaveBtn')));
  el('resetCancelBtn').addEventListener('click', () => closeReset());
  el('resetConfirmBtn').addEventListener('click', confirmReset);
  el('resetDialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    closeReset();
  });

  // Opening the title must not create another game, reset the save, or pause
  // the existing realtime clock. The same restored session is used on entry.
  el('titleStart').addEventListener('click', () => {
    el('titleScreen').close();
    if (typeof el('gameContent').focus === 'function') el('gameContent').focus({ preventScroll: true });
  });
  el('titleScreen').addEventListener('cancel', (event) => event.preventDefault());

  const loaded = restore();
  if (!loaded) buildNewSession(Number(el('speedSelect').value));
  if (saveEnabled) store();
  render();
  el('titleScreen').showModal();
  window.setInterval(sync, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
})();
