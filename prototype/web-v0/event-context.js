(function (global) {
  'use strict';

  // Only interpret public marketRumors() records. Lower precision records may
  // still contain private core fields; never read those fields or copy records.
  function forMarket(rumors, cityId, productId, day, travelDays = 0, capturedDay = null) {
    if (!Array.isArray(rumors) || !Number.isSafeInteger(day) || day < 1 ||
        !Number.isSafeInteger(travelDays) || travelDays < 0) return [];
    return rumors.filter(event => event && event.cityId === cityId && event.productId === productId)
      .flatMap(event => {
        if (event.precision === 'rumor') {
          return [{ label: '시장 변동 소문 · 방향·종료일 미확인', timing: null, observation: null }];
        }
        if (event.precision !== 'full' && event.precision !== 'partial') return [];
        const direction = event.kind === 'demand' ? '수요 증가 · 가격 상승 압력'
          : event.kind === 'shortage' ? '공급 차질 · 가격 상승 압력'
          : event.kind === 'supply' ? '공급 증가 · 가격 하락 압력'
          : '시장 변동 · 방향 미확인';
        if (event.precision === 'partial') {
          return [{ label: '시장 보고: ' + direction, timing: '종료일 미확인', observation: null }];
        }
        const expiry = Number.isSafeInteger(event.expiresDay) && event.expiresDay >= 1 ? event.expiresDay : null;
        if (expiry !== null && expiry < day) return [];
        const arrival = day + travelDays;
        let timing = '종료일 미확인';
        if (expiry !== null) {
          timing = '종료 예정 Day ' + expiry;
          if (travelDays === 0) timing += expiry === day ? ' · 오늘 종료일' : ' · ' + (expiry - day) + '일 남음';
          else timing += arrival > expiry ? ' · 도착 전 종료 예정'
            : arrival === expiry ? ' · 종료일에 도착 예정'
            : ' · 도착 예정일이 종료일 이전';
        }
        let observation = null;
        if (Number.isSafeInteger(capturedDay) && capturedDay >= 1 && capturedDay <= day &&
            Number.isSafeInteger(event.createdDay) && event.createdDay >= 1 && event.createdDay <= day) {
          if (capturedDay < event.createdDay) observation = '관측 시세는 사건 발생 전 기록';
          else if (capturedDay === event.createdDay) observation = '사건 발생일과 같은 날 관측 · 전후 순서 미확인';
        }
        return [{
          label: (typeof event.title === 'string' && event.title ? event.title + ' · ' : '') + direction,
          timing, observation
        }];
      });
  }

  const api = { forMarket };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MerchantGlobeEventContext = api;
})(typeof window !== 'undefined' ? window : globalThis);
