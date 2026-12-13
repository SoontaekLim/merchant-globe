import { getEconomyBaseline } from '@merchant-globe/game-core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function App() {
  const { economyVersion, cities, products } = getEconomyBaseline();

  return (
    <main>
      <header>
        <h1>Merchant Globe</h1>
        <p>도시 간 무역과 경제를 다루는 시뮬레이션 게임</p>
      </header>
      <section aria-labelledby="economy-heading">
        <h2 id="economy-heading">경제 기준 v{economyVersion}</h2>
        <p className="summary">도시 {cities.length}곳 · 상품 {products.length}종</p>
        <ul aria-label="기준 도시" className="ports">
          {cities.map(({ id, name }) => <li key={id}>{name}</li>)}
        </ul>
        <p className="status">Foundation F1 개발 빌드 · 거래 기능은 준비 중입니다.</p>
      </section>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

createRoot(root).render(<StrictMode><App /></StrictMode>);
