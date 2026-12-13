const SUIT_SYMBOLS = {
  spades: '♠',
  hearts: '♥',
  clubs: '♣',
  diamonds: '♦',
};

const SUIT_NAMES_RO = {
  spades: 'Pică',
  hearts: 'Inimă Roșie',
  clubs: 'Treflă',
  diamonds: 'Romb',
};

const RANK_LABELS = {
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

const RANK_NAMES_RO = {
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'Valet',
  12: 'Damă',
  13: 'Popă',
  14: 'As',
};

// Așezare autentică Bicycle Standard Poker în viewBox 0 0 60 112: [x, y, inverted]
const PIP_LAYOUTS = {
  3: [
    [30, 18, 0],
    [30, 56, 0],
    [30, 94, 1],
  ],
  4: [
    [15.5, 19, 0],
    [44.5, 19, 0],
    [15.5, 93, 1],
    [44.5, 93, 1],
  ],
  5: [
    [15.5, 19, 0],
    [44.5, 19, 0],
    [30, 56, 0],
    [15.5, 93, 1],
    [44.5, 93, 1],
  ],
  6: [
    [15.5, 18, 0],
    [44.5, 18, 0],
    [15.5, 56, 0],
    [44.5, 56, 0],
    [15.5, 94, 1],
    [44.5, 94, 1],
  ],
  7: [
    [15.5, 18, 0],
    [44.5, 18, 0],
    [30, 36.5, 0],
    [15.5, 56, 0],
    [44.5, 56, 0],
    [15.5, 94, 1],
    [44.5, 94, 1],
  ],
  8: [
    [15.5, 18, 0],
    [44.5, 18, 0],
    [30, 36.5, 0],
    [15.5, 56, 0],
    [44.5, 56, 0],
    [30, 75.5, 1],
    [15.5, 94, 1],
    [44.5, 94, 1],
  ],
  9: [
    [15, 15.5, 0],
    [45, 15.5, 0],
    [15, 42, 0],
    [45, 42, 0],
    [30, 56, 0],
    [15, 70, 1],
    [45, 70, 1],
    [15, 96.5, 1],
    [45, 96.5, 1],
  ],
  10: [
    [15, 14.5, 0],
    [45, 14.5, 0],
    [30, 28.5, 0],
    [15, 42, 0],
    [45, 42, 0],
    [15, 70, 1],
    [45, 70, 1],
    [30, 83.5, 1],
    [15, 97.5, 1],
    [45, 97.5, 1],
  ],
};

// Simboluri de poker în proporții clasice Bicycle (clare, pline, cu contrast excelent)
function getSuitShapeMarkup(suit, fillOverride = 'currentColor') {
  const fill = fillOverride;
  switch (suit) {
    case 'spades':
      return `<path d="M12 1.5 C12 1.5 2.7 8.7 2.7 13.8 C2.7 17.2 5.4 19.0 8.2 19.0 C9.9 19.0 11.1 18.1 11.7 17.0 C11.4 19.3 10.2 21.1 7.7 22.3 L16.3 22.3 C13.8 21.1 12.6 19.3 12.3 17.0 C12.9 18.1 14.1 19.0 15.8 19.0 C18.6 19.0 21.3 17.2 21.3 13.8 C21.3 8.7 12 1.5 12 1.5 Z" fill="${fill}"/>`;
    case 'hearts':
      return `<path d="M12 22.0 C12 22.0 2.2 15.1 2.2 8.4 C2.2 4.7 5.0 2.2 8.1 2.2 C10.1 2.2 11.4 3.4 12 5.1 C12.6 3.4 13.9 2.2 15.9 2.2 C19.0 2.2 21.8 4.7 21.8 8.4 C21.8 15.1 12 22.0 12 22.0 Z" fill="${fill}"/>`;
    case 'clubs':
      return (
        `<circle cx="12" cy="6.5" r="4.25" fill="${fill}"/>` +
        `<circle cx="6.85" cy="13.2" r="4.25" fill="${fill}"/>` +
        `<circle cx="17.15" cy="13.2" r="4.25" fill="${fill}"/>` +
        `<circle cx="12" cy="12.2" r="2.8" fill="${fill}"/>` +
        `<path d="M11.2 13.5 C11.0 17.7 10.0 20.5 7.8 22.3 L16.2 22.3 C14.0 20.5 13.0 17.7 12.8 13.5 Z" fill="${fill}"/>`
      );
    case 'diamonds':
      return `<path d="M12 1.5 Q15.7 8.6 20.6 12.0 Q15.7 15.4 12 22.5 Q8.3 15.4 3.4 12.0 Q8.3 8.6 12 1.5 Z" fill="${fill}"/>`;
    default:
      return '';
  }
}

function renderSuitSvg(suit, className = 'suit-svg') {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${getSuitShapeMarkup(
    suit
  )}</svg>`;
}

function placeSuitInSvg(suit, cx, cy, size, inverted = false, fillOverride = 'currentColor') {
  const scale = (size / 24).toFixed(3);
  const rot = inverted ? ` rotate(180)` : '';
  return `<g transform="translate(${cx} ${cy})${rot} scale(${scale}) translate(-12 -12)">${getSuitShapeMarkup(
    suit,
    fillOverride
  )}</g>`;
}

function renderNumberCenterMarkup(suit, value) {
  const coords = PIP_LAYOUTS[value];
  const pipSize = value <= 5 ? 20.5 : value <= 8 ? 18.2 : 16.4;
  const pipsSvg = coords
    ? coords
        .map(([x, y, inv]) => placeSuitInSvg(suit, x, y, pipSize, Boolean(inv)))
        .join('')
    : placeSuitInSvg(suit, 30, 56, 36, false);

  return `
    <div class="card-pip-field" aria-hidden="true">
      <svg class="card-pip-svg" viewBox="0 0 60 112" preserveAspectRatio="xMidYMid meet">
        ${pipsSvg}
      </svg>
    </div>
    <div class="card-center-mobile" aria-hidden="true">
      <div class="card-mobile-emblem">
        ${renderSuitSvg(suit, 'card-mobile-suit-svg')}
      </div>
    </div>
  `;
}

function renderAceCenterMarkup(suit) {
  // Asul de Pică — emblemă clasică de poker stil Bicycle cu filigran gravat
  if (suit === 'spades') {
    return `
      <div class="card-ace-art card-ace-spades" aria-hidden="true">
        <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
          <!-- Coroană circulară de filigran stil Bicycle -->
          <circle cx="32" cy="51" r="27.2" fill="none" stroke="currentColor" stroke-width="0.65" stroke-dasharray="1.8 1.8" opacity="0.58"/>
          <circle cx="32" cy="51" r="24.2" fill="none" stroke="currentColor" stroke-width="1.05" opacity="0.82"/>
          <circle cx="32" cy="51" r="21.8" fill="none" stroke="var(--bc-gold)" stroke-width="0.7" opacity="0.75"/>
          <!-- Ornamente laterale și sus-jos -->
          <path d="M22 23 Q32 16 42 23 M22 79 Q32 86 42 79" fill="none" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" opacity="0.75"/>
          <polygon points="32,14.5 34.4,18 32,21.5 29.6,18" fill="currentColor" opacity="0.85"/>
          <!-- Pica centrală supradimensionată -->
          ${placeSuitInSvg('spades', 32, 51, 41, false)}
          <!-- Filigran interior alb gravat pe pică -->
          <path d="M32 36.2 C32 36.2 21.4 44.3 21.4 50.6 C21.4 54.4 24.4 56.2 27.6 56.0 C29.5 55.9 31.0 54.8 32 53.6 C33.0 54.8 34.5 55.9 36.4 56.0 C39.6 56.2 42.6 54.4 42.6 50.6 C42.6 44.3 32 36.2 32 36.2 Z" fill="none" stroke="var(--card-paper-hi)" stroke-width="0.9" opacity="0.85"/>
          <circle cx="32" cy="49.5" r="5.6" fill="var(--card-paper-hi)" stroke="var(--bc-gold)" stroke-width="0.9"/>
          <text x="32" y="52.6" text-anchor="middle" font-family="'Oswald', sans-serif" font-size="9.2" font-weight="700" fill="currentColor">R</text>
          <!-- Inscripție clasică de pachet Poker -->
          <line x1="12" y1="88.5" x2="52" y2="88.5" stroke="currentColor" stroke-width="0.65" opacity="0.55"/>
          <text x="32" y="96.5" text-anchor="middle" font-family="'Oswald', sans-serif" font-size="6.8" font-weight="700" letter-spacing="1.4" fill="currentColor">RENTZ ONLINE</text>
          <text x="32" y="103.5" text-anchor="middle" font-family="'Oswald', sans-serif" font-size="4.6" font-weight="600" letter-spacing="1.2" fill="currentColor" opacity="0.65">POKER STANDARD</text>
        </svg>
      </div>
    `;
  }

  // Ceilalți Ași (♥, ♣, ♦): pur stil Bicycle Poker — simbol central mare, curat, puternic
  return `
    <div class="card-ace-art" aria-hidden="true">
      <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
        ${placeSuitInSvg(suit, 32, 56, 40, false)}
      </svg>
    </div>
  `;
}

// Figuri regale ilustrate în paleta clasică Bicycle 4-culori (roșu, albastru regal, auriu, contur negru)
function renderBicycleCourtHalf(rankValue, suit) {
  const isRed = suit === 'hearts' || suit === 'diamonds';
  const primaryRobe = isRed ? 'var(--bc-red)' : 'var(--bc-blue)';
  const secondaryRobe = isRed ? 'var(--bc-blue)' : 'var(--bc-red)';

  if (rankValue === 13) {
    // POPĂ (K): Suveran Bicycle cu coroană roșu-auriu, barbă regală, mantie roșu/albastru și sabie
    return `
      <g>
        <!-- Simbol mic în colțul stâng al chenarului (semnătură Bicycle) -->
        ${placeSuitInSvg(suit, 12.2, 14.5, 11.5, false)}
        <!-- Sabie regală ridicată (dreapta) -->
        <path d="M49.5 10.5 L52 13.5 L51 35 L48 35 L47 13.5 Z" fill="#dce3ec" stroke="var(--bc-ink)" stroke-width="0.9" stroke-linejoin="round"/>
        <line x1="49.5" y1="12.5" x2="49.5" y2="33" stroke="#9aa6b8" stroke-width="0.65"/>
        <rect x="44.8" y="34" width="9.4" height="2.4" rx="1" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.8"/>
        <rect x="48.3" y="36.4" width="2.4" height="5.5" fill="var(--bc-red)" stroke="var(--bc-ink)" stroke-width="0.75"/>
        <circle cx="49.5" cy="42.4" r="1.7" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.7"/>
        <!-- Mantie / umeri regali Bicycle (roșu + albastru + carouri aurii) -->
        <path d="M8 56 L11.5 39 Q19 34 31 34 Q42 34 48 40 L52 56 Z" fill="${primaryRobe}" stroke="var(--bc-ink)" stroke-width="1.05" stroke-linejoin="round"/>
        <!-- Eșarfă / pieptar contrast -->
        <path d="M21 35.5 L31 53.5 L41 35.5 Z" fill="${secondaryRobe}" stroke="var(--bc-ink)" stroke-width="0.95"/>
        <path d="M25.5 35.5 L31 46 L36.5 35.5 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.75"/>
        <!-- Romb ornamental pe piept -->
        <polygon points="31,37.8 33.8,41.4 31,45 28.2,41.4" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.65"/>
        <!-- Bucle păr regal lateral -->
        <path d="M20.5 23 C17.5 24.5 17.5 31 21 33.5 M41.5 23 C44.5 24.5 44.5 31 41 33.5" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.95"/>
        <!-- Chipul Regelui -->
        <ellipse cx="31" cy="26.5" rx="8.8" ry="8.4" fill="var(--bc-skin)" stroke="var(--bc-ink)" stroke-width="1"/>
        <!-- Ochi + sprâncene clasice -->
        <path d="M26 24.2 Q27.8 23.2 29.4 24.2 M32.6 24.2 Q34.2 23.2 36 24.2" fill="none" stroke="var(--bc-ink)" stroke-width="0.85" stroke-linecap="round"/>
        <circle cx="27.8" cy="25.8" r="0.95" fill="var(--bc-ink)"/>
        <circle cx="34.2" cy="25.8" r="0.95" fill="var(--bc-ink)"/>
        <!-- Mustață & Barbă regală stil Bicycle -->
        <path d="M22.8 28.8 Q26 36.2 31 36.6 Q36 36.2 39.2 28.8 Q35.5 31.2 31 30.2 Q26.5 31.2 22.8 28.8 Z" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.9" stroke-linejoin="round"/>
        <path d="M25.2 29.3 Q28.2 27.6 31 29.5 Q33.8 27.6 36.8 29.3" fill="none" stroke="var(--bc-ink)" stroke-width="0.95" stroke-linecap="round"/>
        <!-- Coroana clasică Bicycle (auriu + cupolă roșie + bandă albă) -->
        <path d="M21 19 Q31 12.5 41 19 Z" fill="var(--bc-red)" stroke="var(--bc-ink)" stroke-width="0.8"/>
        <path d="M20.5 20.5 L21.8 11.2 L26.8 16.2 L31 9.5 L35.2 16.2 L40.2 11.2 L41.5 20.5 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.95" stroke-linejoin="round"/>
        <rect x="20.5" y="19.6" width="21" height="2.8" rx="0.8" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.85"/>
        <circle cx="26" cy="21" r="0.85" fill="var(--bc-red)"/>
        <circle cx="31" cy="21" r="0.95" fill="var(--bc-blue)"/>
        <circle cx="36" cy="21" r="0.85" fill="var(--bc-red)"/>
      </g>
    `;
  }

  if (rankValue === 12) {
    // DAMĂ (Q): Regină Bicycle cu coroană aurie, voal regal, guler de dantelă și Trandafirul Tudor
    return `
      <g>
        ${placeSuitInSvg(suit, 12.2, 14.5, 11.5, false)}
        <!-- Voal regal lateral -->
        <path d="M19.5 18 Q14.5 25 16.5 39 L45.5 39 Q47.5 25 42.5 18 Z" fill="${secondaryRobe}" stroke="var(--bc-ink)" stroke-width="0.95"/>
        <path d="M21 20 Q17.5 26 19 37 L43 37 Q44.5 26 41 20 Z" fill="var(--bc-gold)" opacity="0.85"/>
        <!-- Rochie regală brocată -->
        <path d="M9.5 56 L13.5 38.5 Q21 34.5 31 34.5 Q41 34.5 48.5 38.5 L52.5 56 Z" fill="${primaryRobe}" stroke="var(--bc-ink)" stroke-width="1.05" stroke-linejoin="round"/>
        <!-- Guler alb regal & corset auriu -->
        <path d="M21.5 35.5 Q31 41.5 40.5 35.5 L38.5 39.5 Q31 44.5 23.5 39.5 Z" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.8"/>
        <path d="M26 40.5 L31 53.5 L36 40.5 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.8"/>
        <circle cx="31" cy="45.2" r="2.2" fill="${secondaryRobe}" stroke="var(--bc-ink)" stroke-width="0.65"/>
        <!-- Chipul Reginei -->
        <ellipse cx="31" cy="26.8" rx="8.1" ry="8.2" fill="var(--bc-skin)" stroke="var(--bc-ink)" stroke-width="0.95"/>
        <!-- Păr auriu încadrând chipul -->
        <path d="M22.5 24 Q24 19.5 31 20 Q38 19.5 39.5 24 Q36 21.8 31 22.2 Q26 21.8 22.5 24 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.75"/>
        <circle cx="27.8" cy="26.2" r="0.9" fill="var(--bc-ink)"/>
        <circle cx="34.2" cy="26.2" r="0.9" fill="var(--bc-ink)"/>
        <path d="M29.2 30.8 Q31 32.2 32.8 30.8" fill="none" stroke="var(--bc-red)" stroke-width="1.15" stroke-linecap="round"/>
        <!-- Coroana Reginei Bicycle -->
        <path d="M22 19.8 L23.5 12.2 L27.5 16.4 L31 10.2 L34.5 16.4 L38.5 12.2 L40 19.8 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.9" stroke-linejoin="round"/>
        <circle cx="31" cy="9.6" r="1.45" fill="var(--bc-red)" stroke="var(--bc-ink)" stroke-width="0.6"/>
        <rect x="22" y="19" width="18" height="2.4" rx="0.7" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.8"/>
        <!-- Trandafirul clasic Tudor (semnătura DAMEI Bicycle, în dreapta) -->
        <line x1="48.5" y1="30" x2="45.5" y2="43.5" stroke="#1e7c44" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="49" cy="25.5" r="4.6" fill="var(--bc-red)" stroke="var(--bc-ink)" stroke-width="0.85"/>
        <circle cx="49" cy="25.5" r="2.2" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.65"/>
        <circle cx="49" cy="25.5" r="0.8" fill="var(--card-paper-hi)"/>
      </g>
    `;
  }

  // VALET (J): Cavaler Bicycle cu beretă regală cu pană, păr ondulat, tunică și halebardă
  return `
    <g>
      ${placeSuitInSvg(suit, 12.2, 14.5, 11.5, false)}
      <!-- Halebardă clasică Bicycle (dreapta) -->
      <line x1="49.5" y1="12" x2="49.5" y2="44" stroke="var(--bc-gold)" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="49.5" y1="12" x2="49.5" y2="44" stroke="var(--bc-ink)" stroke-width="0.65"/>
      <path d="M49.5 9.5 L52.5 17.5 L49.5 16 L46.5 17.5 Z" fill="#dce3ec" stroke="var(--bc-ink)" stroke-width="0.85" stroke-linejoin="round"/>
      <path d="M49.5 19.5 Q43.5 21 43.5 26 Q46.5 24.5 49.5 25.5 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.8" stroke-linejoin="round"/>
      <!-- Tunică regală de Valet -->
      <path d="M9.5 56 L13 38.5 Q20 34.5 31 34.5 Q41 34.5 47.5 39 L51.5 56 Z" fill="${primaryRobe}" stroke="var(--bc-ink)" stroke-width="1.05" stroke-linejoin="round"/>
      <!-- Benzi verticale aurii și guler alb -->
      <path d="M22.5 35.5 L26 54.5 L36 54.5 L39.5 35.5 Z" fill="${secondaryRobe}" stroke="var(--bc-ink)" stroke-width="0.85"/>
      <line x1="31" y1="36.5" x2="31" y2="54.5" stroke="var(--bc-gold)" stroke-width="2.4"/>
      <path d="M23.5 35.5 Q31 40 38.5 35.5" fill="none" stroke="var(--card-paper-hi)" stroke-width="2.2" stroke-linecap="round"/>
      <!-- Păr bob ondulat clasic Bicycle -->
      <path d="M21 22 C17 25 17.5 32.5 22 34.2 L40 34.2 C44.5 32.5 45 25 41 22 Z" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.95"/>
      <!-- Chip tânăr de Valet -->
      <ellipse cx="31" cy="27.2" rx="8.0" ry="7.9" fill="var(--bc-skin)" stroke="var(--bc-ink)" stroke-width="0.95"/>
      <circle cx="28" cy="26.5" r="0.9" fill="var(--bc-ink)"/>
      <circle cx="34" cy="26.5" r="0.9" fill="var(--bc-ink)"/>
      <path d="M29 31.2 Q31 32.4 33 31.2" fill="none" stroke="var(--bc-ink)" stroke-width="0.85" stroke-linecap="round"/>
      <!-- Beretă regală cu pană albă orientată curat spre dreapta -->
      <path d="M19 18.5 Q22 10.5 31.5 11 Q41 11.2 43.5 18.2 Z" fill="${primaryRobe}" stroke="var(--bc-ink)" stroke-width="0.95" stroke-linejoin="round"/>
      <path d="M36 11.8 Q42.5 8.5 45.8 13.6 Q41.5 14.8 36.8 14 Z" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="0.75"/>
      <rect x="19.5" y="17.8" width="23" height="3.2" rx="1.2" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.85"/>
    </g>
  `;
}

function renderCourtCenterMarkup(suit, value) {
  const half = renderBicycleCourtHalf(value, suit);
  return `
    <div class="card-court-frame" aria-hidden="true">
      <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
        <!-- Fundal alb curat și ramă clasică dublă Bicycle -->
        <rect x="2" y="2" width="60" height="108" rx="2.5" fill="var(--card-paper-hi)" stroke="var(--bc-ink)" stroke-width="1.25"/>
        <rect x="4.2" y="4.2" width="55.6" height="103.6" rx="1.4" fill="none" stroke="var(--bc-gold)" stroke-width="0.65" opacity="0.85"/>
        <!-- Decupare curată în interiorul ramei de figură -->
        <svg x="4.5" y="4.5" width="55" height="103" viewBox="4.5 4.5 55 103" overflow="hidden">
          <!-- Jumătate sus -->
          ${half}
          <!-- Jumătate jos oglindită 180° (clasic Bicycle double-ended) -->
          <g transform="rotate(180 32 56)">
            ${half}
          </g>
          <!-- Bandă centrală orizontală regală (fără suprapuneri între jumătăți) -->
          <rect x="4.5" y="54.4" width="55" height="3.2" fill="var(--bc-gold)" stroke="var(--bc-ink)" stroke-width="0.9"/>
          <polygon points="32,52.8 35.8,56 32,59.2 28.2,56" fill="var(--bc-red)" stroke="var(--bc-ink)" stroke-width="0.75"/>
        </svg>
        <!-- Chenar final deasupra pentru margini impecabile -->
        <rect x="2" y="2" width="60" height="108" rx="2.5" fill="none" stroke="var(--bc-ink)" stroke-width="1.25"/>
      </svg>
    </div>
  `;
}

// Spate clasic de poker inspirat din Bicycle Rider Back (alb gravat pe roșu crimson / albastru cobalt)
function buildBicycleCardBackSvg() {
  const lattice = [];
  for (let i = -54; i <= 92; i += 7.5) {
    lattice.push(`<line x1="0" y1="${i}" x2="54" y2="${i + 54}"/>`);
    lattice.push(`<line x1="54" y1="${i}" x2="0" y2="${i + 54}"/>`);
  }

  const buildRosette = (cx, cy) => {
    const spokes = [];
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = (deg * Math.PI) / 180;
      const x1 = (cx + Math.cos(rad) * 3.8).toFixed(2);
      const y1 = (cy + Math.sin(rad) * 3.8).toFixed(2);
      const x2 = (cx + Math.cos(rad) * 10.6).toFixed(2);
      const y2 = (cy + Math.sin(rad) * 10.6).toFixed(2);
      spokes.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    }
    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="12.2" fill="var(--card-back-bot)" stroke="var(--card-back-foil)" stroke-width="1.1"/>
        <circle cx="${cx}" cy="${cy}" r="10.4" fill="none" stroke="var(--card-back-foil)" stroke-width="0.55" stroke-dasharray="1.6 1.3"/>
        <g stroke="var(--card-back-foil)" stroke-width="0.65" opacity="0.92">${spokes.join('')}</g>
        <circle cx="${cx}" cy="${cy}" r="4.1" fill="var(--card-back-top)" stroke="var(--card-back-foil)" stroke-width="0.95"/>
        <circle cx="${cx}" cy="${cy}" r="1.5" fill="var(--card-back-foil)"/>
      </g>
    `;
  };

  return `
    <svg class="card-back-svg" viewBox="0 0 70 104" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <!-- Chenar triplu alb stil Bicycle Rider -->
      <rect x="3.5" y="3.5" width="63" height="97" rx="4.2" fill="none" stroke="var(--card-back-foil)" stroke-width="1.35"/>
      <rect x="6" y="6" width="58" height="92" rx="3" fill="none" stroke="var(--card-back-foil)" stroke-width="0.6" stroke-dasharray="1.8 1.6" opacity="0.88"/>
      <rect x="8" y="8" width="54" height="88" rx="2.2" fill="none" stroke="var(--card-back-foil)" stroke-width="0.85" opacity="0.92"/>
      <!-- Rețea fină de romburi decupată curat în interior -->
      <svg x="8" y="8" width="54" height="88" viewBox="0 0 54 88" overflow="hidden">
        <g stroke="var(--card-back-foil)" stroke-width="0.55" opacity="0.28">
          ${lattice.join('')}
        </g>
      </svg>
      <!-- Volute ornamentale în cele 4 colțuri -->
      <path d="M10 19 C10 11 12 10 19 10 M51 10 C58 10 60 11 60 19 M10 85 C10 93 12 94 19 94 M51 94 C58 94 60 93 60 85" fill="none" stroke="var(--card-back-foil)" stroke-width="1.25" stroke-linecap="round"/>
      <circle cx="13.5" cy="13.5" r="1.7" fill="var(--card-back-foil)"/>
      <circle cx="56.5" cy="13.5" r="1.7" fill="var(--card-back-foil)"/>
      <circle cx="13.5" cy="90.5" r="1.7" fill="var(--card-back-foil)"/>
      <circle cx="56.5" cy="90.5" r="1.7" fill="var(--card-back-foil)"/>
      <!-- Cele două rozete clasice Bicycle (sus și jos) -->
      ${buildRosette(35, 25)}
      ${buildRosette(35, 79)}
      <!-- Medalion central oval cu monograma R -->
      <path d="M15 52 Q35 37 55 52 Q35 67 15 52 Z" fill="var(--card-back-bot)" stroke="var(--card-back-foil)" stroke-width="1.15"/>
      <ellipse cx="35" cy="52" rx="12.4" ry="12.4" fill="var(--card-back-top)" stroke="var(--card-back-foil)" stroke-width="1.2"/>
      <ellipse cx="35" cy="52" rx="9.8" ry="9.8" fill="none" stroke="var(--card-back-foil)" stroke-width="0.55" stroke-dasharray="1.5 1.3"/>
      <text x="35" y="57.2" text-anchor="middle" font-family="'Oswald', sans-serif" font-size="14.5" font-weight="700" fill="var(--card-back-foil)">R</text>
      <!-- Accente laterale stânga/dreapta -->
      <circle cx="15" cy="52" r="1.6" fill="var(--card-back-foil)"/>
      <circle cx="55" cy="52" r="1.6" fill="var(--card-back-foil)"/>
    </svg>
  `;
}

const CARD_BACK_SVG_MARKUP = buildBicycleCardBackSvg();

export function isRedSuit(suit) {
  return suit === 'hearts' || suit === 'diamonds';
}

export function getSuitSymbol(suit) {
  return SUIT_SYMBOLS[suit] || '';
}

export function getRankLabel(value) {
  return RANK_LABELS[value] || String(value);
}

export function createCardElement(card, { playable = false, disabled = false, onClick = null } = {}) {
  const el = document.createElement('div');
  const suit = SUIT_SYMBOLS[card.suit] ? card.suit : 'spades';
  const value = Number(card.value) || 0;
  const label = RANK_LABELS[value] || String(card.label || '');
  const colorClass = isRedSuit(suit) ? 'red' : 'black';

  el.className = `playing-card ${colorClass} suit-${suit}`;
  if (value === 14) {
    el.classList.add('is-ace');
  } else if (value >= 11 && value <= 13) {
    el.classList.add('is-court');
  } else {
    el.classList.add('is-number');
  }

  if (suit === 'hearts' && value === 13) {
    el.classList.add('card-signature-kh');
  } else if (suit === 'clubs' && value === 10) {
    el.classList.add('card-signature-10c');
  }

  if (playable) el.classList.add('playable');
  if (disabled) el.classList.add('disabled-card');
  el.dataset.cardId = card.id;
  el.dataset.suit = suit;
  el.dataset.rank = String(value);
  el.setAttribute(
    'aria-label',
    `${RANK_NAMES_RO[value] || label} de ${SUIT_NAMES_RO[suit] || suit}`
  );

  const isTenClass = label === '10' ? ' is-ten' : '';
  const cornerSuitSvg = renderSuitSvg(suit, 'card-suit-svg');
  let centerMarkup;
  if (value === 14) {
    centerMarkup = renderAceCenterMarkup(suit);
  } else if (value >= 11 && value <= 13) {
    centerMarkup = renderCourtCenterMarkup(suit, value);
  } else {
    centerMarkup = renderNumberCenterMarkup(suit, value);
  }

  el.innerHTML = `
    <div class="card-corner top">
      <span class="card-rank${isTenClass}">${label}</span>
      <span class="card-suit-sm">${cornerSuitSvg}</span>
    </div>
    <div class="card-art-stage">${centerMarkup}</div>
    <div class="card-corner bottom" aria-hidden="true">
      <span class="card-rank${isTenClass}">${label}</span>
      <span class="card-suit-sm">${cornerSuitSvg}</span>
    </div>
  `;

  if (playable && typeof onClick === 'function') {
    el.addEventListener('click', () => onClick(card));
  }

  return el;
}

export function createFaceDownCardElement() {
  const el = document.createElement('div');
  el.className = 'playing-card card-back';
  el.setAttribute('aria-label', 'Carte cu fața în jos');
  el.innerHTML = `<div class="card-back-inner">${CARD_BACK_SVG_MARKUP}</div>`;
  return el;
}
