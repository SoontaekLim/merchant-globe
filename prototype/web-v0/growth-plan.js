(function (global) {
  'use strict';
  // Read-only previews use the actual route-cost function.
  function plan(game, destinationId, intelLevels, transportLevels) {
    const route = destinationId ? game.routeInfo(game.cityId, destinationId) : null;
    const cargoCost = game.cargoUpgradeCost();
    const intelCost = game.intelUpgradeCost();
    const transportCost = game.transportUpgradeCost();
    const nextRoute = route && transportCost !== null
      ? game.routeInfo(game.cityId, destinationId, game.transportUpgradeLevel + 1) : null;
    const saving = nextRoute ? route.cost - nextRoute.cost : null;
    const reserve = (cost, trip) => cost === null ? null : {
      affordable: game.cash >= cost, cashAfter: game.cash - cost,
      afterRoute: trip ? game.cash - cost - trip.cost : null
    };
    return {
      route, cash: game.cash,
      cargo: { cost: cargoCost, level: game.cargoUpgradeLevel, capacity: game.capacity,
        nextCapacity: game.capacity + 5, budget: reserve(cargoCost, route) },
      intel: { cost: intelCost, current: intelLevels[game.intelLevel], next: intelLevels[game.intelLevel + 1] || null,
        budget: reserve(intelCost, route) },
      transport: { cost: transportCost, level: game.transportUpgradeLevel,
        current: transportLevels[game.transportUpgradeLevel], next: transportLevels[game.transportUpgradeLevel + 1] || null,
        nextRoute, saving, breakEvenTrips: saving > 0 ? Math.ceil(transportCost / saving) : null,
        budget: reserve(transportCost, nextRoute) }
    };
  }
  const api = { plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MerchantGlobeGrowthPlan = api;
})(typeof window !== 'undefined' ? window : globalThis);
