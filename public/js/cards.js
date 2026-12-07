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

// Coordonate autentice de pachet francez clasic în viewBox 0 0 60 112: [x, y, inverted]
const PIP_LAYOUTS = {
  3: [
    [30, 19, 0],
    [30, 56, 0],
    [30, 93, 1],
  ],
  4: [
    [16, 20, 0],
    [44, 20, 0],
    [16, 92, 1],
    [44, 92, 1],
  ],
  5: [
    [16, 20, 0],
    [44, 20, 0],
    [30, 56, 0],
    [16, 92, 1],
    [44, 92, 1],
  ],
  6: [
    [16, 19, 0],
    [44, 19, 0],
    [16, 56, 0],
    [44, 56, 0],
    [16, 93, 1],
    [44, 93, 1],
  ],
  7: [
    [16, 19, 0],
    [44, 19, 0],
    [30, 37, 0],
    [16, 56, 0],
    [44, 56, 0],
    [16, 93, 1],
    [44, 93, 1],
  ],
  8: [
    [16, 19, 0],
    [44, 19, 0],
    [30, 37, 0],
    [16, 56, 0],
    [44, 56, 0],
    [30, 75, 1],
    [16, 93, 1],
    [44, 93, 1],
  ],
  9: [
    [15.5, 16, 0],
    [44.5, 16, 0],
    [15.5, 42, 0],
    [44.5, 42, 0],
    [30, 56, 0],
    [15.5, 70, 1],
    [44.5, 70, 1],
    [15.5, 96, 1],
    [44.5, 96, 1],
  ],
  10: [
    [15.5, 15, 0],
    [44.5, 15, 0],
    [30, 29, 0],
    [15.5, 42, 0],
    [44.5, 42, 0],
    [15.5, 70, 1],
    [44.5, 70, 1],
    [30, 83, 1],
    [15.5, 97, 1],
    [44.5, 97, 1],
  ],
};

function getSuitShapeMarkup(suit, withGlint = false) {
  switch (suit) {
    case 'spades':
      return (
        `<path d="M12 1.8 C12 1.8 3.2 8.4 3.2 13.7 C3.2 16.9 5.7 18.7 8.4 18.7 C10.0 18.7 11.1 17.9 11.7 16.9 C11.4 19.2 10.3 20.9 8.1 22.0 Q12 21.1 15.9 22.0 C13.7 20.9 12.6 19.2 12.3 16.9 C12.9 17.9 14.0 18.7 15.6 18.7 C18.3 18.7 20.8 16.9 20.8 13.7 C20.8 8.4 12 1.8 12 1.8 Z" fill="currentColor"/>` +
        (withGlint
          ? `<path d="M11.1 5.0 C9.2 7.2 6.4 10.3 6.0 13.1 C5.8 14.4 6.5 15.3 7.4 15.6" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="1.05" stroke-linecap="round"/>`
          : '')
      );
    case 'hearts':
      return (
        `<path d="M12 21.6 C12 21.6 2.6 15.2 2.6 8.6 C2.6 5.0 5.3 2.6 8.3 2.6 C10.2 2.6 11.4 3.6 12 5.2 C12.6 3.6 13.8 2.6 15.7 2.6 C18.7 2.6 21.4 5.0 21.4 8.6 C21.4 15.2 12 21.6 12 21.6 Z" fill="currentColor"/>` +
        (withGlint
          ? `<path d="M5.6 8.6 C5.6 6.4 6.9 5.2 8.5 5.1" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="1.15" stroke-linecap="round"/>`
          : '')
      );
    case 'clubs':
      return (
        `<circle cx="12" cy="6.6" r="4.15" fill="currentColor"/>` +
        `<circle cx="7.0" cy="13.2" r="4.15" fill="currentColor"/>` +
        `<circle cx="17.0" cy="13.2" r="4.15" fill="currentColor"/>` +
        `<circle cx="12" cy="12.2" r="2.65" fill="currentColor"/>` +
        `<path d="M11.25 13.6 C11.05 17.6 10.1 20.3 8.1 22.0 Q12 21.1 15.9 22.0 C13.9 20.3 12.95 17.6 12.75 13.6 Z" fill="currentColor"/>` +
        (withGlint
          ? `<path d="M10.2 5.4 A2.2 2.2 0 0 1 12.3 4.3 M5.1 12.3 A2.2 2.2 0 0 1 7.0 10.9" fill="none" stroke="rgba(255,255,255,0.26)" stroke-width="0.95" stroke-linecap="round"/>`
          : '')
      );
    case 'diamonds':
      return (
        `<path d="M12 1.9 Q15.3 8.7 20.4 12.0 Q15.3 15.3 12 22.1 Q8.7 15.3 3.6 12.0 Q8.7 8.7 12 1.9 Z" fill="currentColor"/>` +
        (withGlint
          ? `<path d="M12 5.0 Q10.0 9.6 7.0 12.0 L12 12.0 Z" fill="rgba(255,255,255,0.2)"/>`
          : '')
      );
    default:
      return '';
  }
}

function renderSuitSvg(suit, className = 'suit-svg', withGlint = false) {
  return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${getSuitShapeMarkup(
    suit,
    withGlint
  )}</svg>`;
}

function placeSuitInSvg(suit, cx, cy, size, inverted = false, withGlint = false) {
  const scale = (size / 24).toFixed(3);
  const rot = inverted ? ` rotate(180)` : '';
  return `<g transform="translate(${cx} ${cy})${rot} scale(${scale}) translate(-12 -12)">${getSuitShapeMarkup(
    suit,
    withGlint
  )}</g>`;
}

function renderNumberCenterMarkup(suit, value) {
  const coords = PIP_LAYOUTS[value];
  const pipSize = value <= 5 ? 19.5 : value <= 8 ? 17.2 : 15.6;
  const pipsSvg = coords
    ? coords
        .map(([x, y, inv]) => placeSuitInSvg(suit, x, y, pipSize, Boolean(inv), false))
        .join('')
    : placeSuitInSvg(suit, 30, 56, 34, false, true);

  const isTenClubs = suit === 'clubs' && value === 10;
  const tenClubsFlourish = isTenClubs
    ? `
      <rect x="3" y="3" width="54" height="106" rx="4" fill="none" stroke="var(--card-accent-emerald)" stroke-width="0.9" opacity="0.62"/>
      <polygon points="30,49.5 34.5,56 30,62.5 25.5,56" fill="var(--card-gold)" opacity="0.34"/>
      <circle cx="30" cy="56" r="1.4" fill="var(--card-accent-emerald)" opacity="0.72"/>
    `
    : '';

  return `
    <div class="card-pip-field" aria-hidden="true">
      <svg class="card-pip-svg" viewBox="0 0 60 112" preserveAspectRatio="xMidYMid meet">
        ${tenClubsFlourish}
        ${pipsSvg}
      </svg>
    </div>
    <div class="card-center-mobile" aria-hidden="true">
      <div class="card-mobile-emblem">
        ${renderSuitSvg(suit, 'card-mobile-suit-svg', true)}
      </div>
    </div>
  `;
}

function renderAceCenterMarkup(suit) {
  if (suit === 'spades') {
    return `
      <div class="card-ace-art card-ace-spades" aria-hidden="true">
        <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
          <rect x="4" y="4" width="56" height="104" rx="5" fill="none" stroke="var(--card-gold)" stroke-width="0.85" opacity="0.58"/>
          <rect x="7" y="7" width="50" height="98" rx="3" fill="none" stroke="var(--card-gold)" stroke-width="0.45" opacity="0.42"/>
          <polygon points="32,12 35,15.5 32,19 29,15.5" fill="var(--card-gold)" opacity="0.75"/>
          <circle cx="32" cy="54" r="24" fill="none" stroke="var(--card-gold)" stroke-width="0.95" stroke-dasharray="2.4 2.1" opacity="0.65"/>
          <circle cx="32" cy="54" r="20.5" fill="rgba(196,152,58,0.08)" stroke="var(--card-gold)" stroke-width="0.65" opacity="0.72"/>
          <g stroke="var(--card-gold)" stroke-width="0.7" opacity="0.55">
            <line x1="32" y1="26" x2="32" y2="30"/>
            <line x1="32" y1="78" x2="32" y2="82"/>
            <line x1="5" y1="54" x2="9" y2="54"/>
            <line x1="55" y1="54" x2="59" y2="54"/>
            <line x1="14" y1="36" x2="17" y2="39"/>
            <line x1="50" y1="36" x2="47" y2="39"/>
            <line x1="14" y1="72" x2="17" y2="69"/>
            <line x1="50" y1="72" x2="47" y2="69"/>
          </g>
          ${placeSuitInSvg('spades', 32, 54, 38, false, true)}
          <polygon points="32,45.2 38.2,52.5 32,59.8 25.8,52.5" fill="currentColor" stroke="var(--card-gold-bright)" stroke-width="0.95" opacity="0.96"/>
          <text x="32" y="55.1" text-anchor="middle" font-family="'Playfair Display', Georgia, serif" font-size="7.4" font-weight="800" fill="var(--card-gold-bright)">R</text>
          <path d="M16 89 L48 89 M19 98.5 L45 98.5" stroke="var(--card-gold)" stroke-width="0.65" opacity="0.65"/>
          <text x="32" y="96" text-anchor="middle" font-family="'Playfair Display', Georgia, serif" font-size="6.4" font-weight="700" letter-spacing="1.7" fill="var(--card-gold-deep)">RENTZ</text>
        </svg>
      </div>
    `;
  }

  return `
    <div class="card-ace-art" aria-hidden="true">
      <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
        <rect x="4" y="4" width="56" height="104" rx="5" fill="none" stroke="var(--card-gold)" stroke-width="0.8" opacity="0.5"/>
        <polygon points="32,20 53,56 32,92 11,56" fill="rgba(196,152,58,0.07)" stroke="var(--card-gold)" stroke-width="0.85" opacity="0.65"/>
        <polygon points="32,26 48,56 32,86 16,56" fill="none" stroke="var(--card-gold)" stroke-width="0.45" opacity="0.48"/>
        <polygon points="32,12 34.4,15 32,18 29.6,15" fill="var(--card-gold)" opacity="0.72"/>
        <polygon points="32,94 34.4,97 32,100 29.6,97" fill="var(--card-gold)" opacity="0.72"/>
        ${placeSuitInSvg(suit, 32, 56, 36, false, true)}
      </svg>
    </div>
  `;
}

function renderCourtHalfMarkup(rankValue, suit) {
  if (rankValue === 13) {
    // POPĂ (K): Coroană regală cu 5 vârfuri, sceptre încrucișate și medalion heralding
    return `
      <g>
        <!-- Mantie / arc regal subtil -->
        <path d="M10 47 Q14 26 32 23 Q50 26 54 47 Z" fill="currentColor" opacity="0.09"/>
        <!-- Sceptre / spade aurite încrucișate -->
        <line x1="15" y1="45" x2="46" y2="17" stroke="var(--card-gold)" stroke-width="1.35" stroke-linecap="round" opacity="0.78"/>
        <line x1="49" y1="45" x2="18" y2="17" stroke="var(--card-gold)" stroke-width="1.35" stroke-linecap="round" opacity="0.78"/>
        <circle cx="47.2" cy="15.8" r="2.1" fill="var(--card-gold)"/>
        <circle cx="16.8" cy="15.8" r="2.1" fill="var(--card-gold)"/>
        <!-- Coroana Suveranului -->
        <path d="M17 29 L19 17 L25.5 23 L32 13 L38.5 23 L45 17 L47 29 Z" fill="var(--card-gold)" stroke="var(--card-gold-deep)" stroke-width="0.85" stroke-linejoin="round"/>
        <rect x="17" y="29" width="30" height="4.2" rx="1.2" fill="var(--card-gold-deep)"/>
        <circle cx="19" cy="15.4" r="1.45" fill="var(--card-gold-bright)" stroke="var(--card-gold-deep)" stroke-width="0.5"/>
        <circle cx="32" cy="11.2" r="1.85" fill="currentColor" stroke="var(--card-gold-deep)" stroke-width="0.55"/>
        <circle cx="45" cy="15.4" r="1.45" fill="var(--card-gold-bright)" stroke="var(--card-gold-deep)" stroke-width="0.5"/>
        <!-- Pietre prețioase pe bandă -->
        <circle cx="24" cy="31.1" r="1.15" fill="var(--card-gold-bright)"/>
        <circle cx="32" cy="31.1" r="1.35" fill="currentColor"/>
        <circle cx="40" cy="31.1" r="1.15" fill="var(--card-gold-bright)"/>
        <!-- Emblemă simbol sub coroană -->
        ${placeSuitInSvg(suit, 32, 39.8, 12.0, false, false)}
      </g>
    `;
  }

  if (rankValue === 12) {
    // DAMĂ (Q): Diademă regală cu perle, volute florale și broșă cu simbol
    return `
      <g>
        <!-- Arc catifelat -->
        <path d="M12 47 Q17 27 32 24 Q47 27 52 47 Z" fill="currentColor" opacity="0.08"/>
        <!-- Volute laterale elegante -->
        <path d="M14 42 C11 33 17 24 25 24 M50 42 C53 33 47 24 39 24" fill="none" stroke="var(--card-gold)" stroke-width="1.05" stroke-linecap="round" opacity="0.82"/>
        <!-- Flori / perle laterale -->
        <circle cx="15.5" cy="36" r="2.2" fill="currentColor" opacity="0.22"/>
        <circle cx="15.5" cy="36" r="1.05" fill="var(--card-gold-deep)"/>
        <circle cx="48.5" cy="36" r="2.2" fill="currentColor" opacity="0.22"/>
        <circle cx="48.5" cy="36" r="1.05" fill="var(--card-gold-deep)"/>
        <!-- Diadema Reginei -->
        <path d="M18 29 Q22 19 26.5 23.5 Q32 11.8 37.5 23.5 Q42 19 46 29 Z" fill="var(--card-gold)" stroke="var(--card-gold-deep)" stroke-width="0.8" stroke-linejoin="round"/>
        <path d="M18 29 Q32 26.2 46 29 L45 32 Q32 29.8 19 32 Z" fill="var(--card-gold-deep)"/>
        <circle cx="21.5" cy="19.2" r="1.35" fill="var(--card-gold-bright)" stroke="var(--card-gold-deep)" stroke-width="0.45"/>
        <circle cx="32" cy="11.4" r="1.85" fill="currentColor" stroke="var(--card-gold-deep)" stroke-width="0.5"/>
        <circle cx="42.5" cy="19.2" r="1.35" fill="var(--card-gold-bright)" stroke="var(--card-gold-deep)" stroke-width="0.45"/>
        <circle cx="27" cy="21.8" r="1.0" fill="var(--card-gold-bright)"/>
        <circle cx="37" cy="21.8" r="1.0" fill="var(--card-gold-bright)"/>
        <!-- Broșă simbol -->
        <ellipse cx="32" cy="39.4" rx="8.6" ry="6.1" fill="none" stroke="var(--card-gold)" stroke-width="0.75" opacity="0.78"/>
        ${placeSuitInSvg(suit, 32, 39.5, 11.4, false, false)}
      </g>
    `;
  }

  // VALET (J): Scut cavaleresc, vârf de halebardă / fleur-de-lis și coroniță chevron
  return `
    <g>
      <!-- Bannere în diagonală -->
      <path d="M12 46 L32 24 L52 46 Z" fill="currentColor" opacity="0.08"/>
      <!-- Halebardă verticală / fleur-de-lis -->
      <path d="M32 10 L35.2 18.8 L32 16.9 L28.8 18.8 Z" fill="var(--card-gold)" stroke="var(--card-gold-deep)" stroke-width="0.65"/>
      <path d="M22 21 C24.5 15.2 28.5 15.2 31 20 M42 21 C39.5 15.2 35.5 15.2 33 20" fill="none" stroke="var(--card-gold-deep)" stroke-width="1.2" stroke-linecap="round"/>
      <!-- Coroniță chevron -->
      <path d="M20 26 L26 20.6 L32 24.5 L38 20.6 L44 26 L42.5 29.1 L21.5 29.1 Z" fill="var(--card-gold)" stroke="var(--card-gold-deep)" stroke-width="0.75" stroke-linejoin="round"/>
      <!-- Scut cavaleresc -->
      <path d="M22.5 31.6 L41.5 31.6 L41.5 38.2 Q41.5 43.8 32 46.2 Q22.5 43.8 22.5 38.2 Z" fill="rgba(255,254,248,0.75)" stroke="var(--card-gold-deep)" stroke-width="0.95"/>
      ${placeSuitInSvg(suit, 32, 38.5, 11.2, false, false)}
      <!-- Accente laterale -->
      <polygon points="15,35 17.4,38 15,41 12.6,38" fill="var(--card-gold)" opacity="0.75"/>
      <polygon points="49,35 51.4,38 49,41 46.6,38" fill="var(--card-gold)" opacity="0.75"/>
    </g>
  `;
}

function renderCourtCenterMarkup(suit, value) {
  const half = renderCourtHalfMarkup(value, suit);
  const isKingHearts = suit === 'hearts' && value === 13;
  const rankGlyph = RANK_LABELS[value] || '';
  return `
    <div class="card-court-frame${isKingHearts ? ' is-king-hearts' : ''}" aria-hidden="true">
      <svg class="card-art-svg" viewBox="0 0 64 112" preserveAspectRatio="xMidYMid meet">
        <rect x="2.5" y="2.5" width="59" height="107" rx="4.5" fill="var(--card-court-bg)" stroke="var(--card-gold-deep)" stroke-width="1.1" opacity="0.92"/>
        <rect x="5" y="5" width="54" height="102" rx="3" fill="none" stroke="var(--card-gold)" stroke-width="0.6" opacity="0.72"/>
        ${
          isKingHearts
            ? `<rect x="6.8" y="6.8" width="50.4" height="98.4" rx="2.2" fill="none" stroke="currentColor" stroke-width="0.55" opacity="0.34"/>`
            : ''
        }
        <!-- Colțare ornamentale aurite -->
        <circle cx="8.2" cy="8.2" r="1.2" fill="var(--card-gold-deep)" opacity="0.7"/>
        <circle cx="55.8" cy="8.2" r="1.2" fill="var(--card-gold-deep)" opacity="0.7"/>
        <circle cx="8.2" cy="103.8" r="1.2" fill="var(--card-gold-deep)" opacity="0.7"/>
        <circle cx="55.8" cy="103.8" r="1.2" fill="var(--card-gold-deep)" opacity="0.7"/>
        <!-- Jumătate sus -->
        ${half}
        <!-- Jumătate jos oglindită 180° (clasic double-ended) -->
        <g transform="rotate(180 32 56)">
          ${half}
        </g>
        <!-- Eșarfă centrală heraldică -->
        <path d="M5 60 L59 52" stroke="var(--card-gold-deep)" stroke-width="1.25" opacity="0.75"/>
        <path d="M5 52 L59 60" stroke="var(--card-gold)" stroke-width="0.65" opacity="0.45"/>
        <polygon points="32,46.2 43.2,56 32,65.8 20.8,56" fill="var(--card-paper-hi)" stroke="var(--card-gold-deep)" stroke-width="1.15"/>
        <polygon points="32,49 39.8,56 32,63 24.2,56" fill="none" stroke="var(--card-gold)" stroke-width="0.55" opacity="0.75"/>
        <text x="32" y="60.1" text-anchor="middle" font-family="'Playfair Display', Georgia, serif" font-size="11.6" font-weight="800" fill="currentColor">${rankGlyph}</text>
      </svg>
    </div>
  `;
}

function buildCardBackSvg() {
  // Rețea guilloché simetrică decupată nativ de un <svg> imbricat (fără id-uri duplicate în DOM)
  const diagLines = [];
  for (let i = -56; i <= 92; i += 8) {
    diagLines.push(`<line x1="0" y1="${i}" x2="55" y2="${i + 55}"/>`);
    diagLines.push(`<line x1="55" y1="${i}" x2="0" y2="${i + 55}"/>`);
  }

  return `
    <svg class="card-back-svg" viewBox="0 0 70 104" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <!-- Chenar exterior dublu cu folie aurie -->
      <rect x="4" y="4" width="62" height="96" rx="4.8" fill="none" stroke="var(--card-back-foil)" stroke-width="1.25" opacity="0.92"/>
      <rect x="7.5" y="7.5" width="55" height="89" rx="2.8" fill="none" stroke="var(--card-back-foil)" stroke-width="0.65" opacity="0.62"/>
      <!-- Rețea geometrică clasică decupată exact în interiorul ramei -->
      <svg x="7.5" y="7.5" width="55" height="89" viewBox="0 0 55 89" overflow="hidden">
        <g stroke="var(--card-back-foil)" stroke-width="0.52" opacity="0.24">
          ${diagLines.join('')}
        </g>
      </svg>
      <!-- Ornamente de colț simetrice -->
      <path d="M10.5 17.5 Q10.5 10.5 17.5 10.5 M52.5 10.5 Q59.5 10.5 59.5 17.5 M10.5 86.5 Q10.5 93.5 17.5 93.5 M52.5 93.5 Q59.5 93.5 59.5 86.5" fill="none" stroke="var(--card-back-foil)" stroke-width="1.15" stroke-linecap="round" opacity="0.9"/>
      <circle cx="13" cy="13" r="1.35" fill="var(--card-back-foil)" opacity="0.88"/>
      <circle cx="57" cy="13" r="1.35" fill="var(--card-back-foil)" opacity="0.88"/>
      <circle cx="13" cy="91" r="1.35" fill="var(--card-back-foil)" opacity="0.88"/>
      <circle cx="57" cy="91" r="1.35" fill="var(--card-back-foil)" opacity="0.88"/>
      <!-- Romb și medalion central Rentz Online -->
      <polygon points="35,15.5 57.5,52 35,88.5 12.5,52" fill="none" stroke="var(--card-back-foil)" stroke-width="0.85" opacity="0.64"/>
      <polygon points="35,19.5 54,52 35,84.5 16,52" fill="none" stroke="var(--card-back-foil)" stroke-width="0.45" opacity="0.42"/>
      <ellipse cx="35" cy="52" rx="16.2" ry="22.2" fill="var(--card-back-bot)" stroke="var(--card-back-foil)" stroke-width="1.3" opacity="0.98"/>
      <ellipse cx="35" cy="52" rx="13" ry="18.6" fill="none" stroke="var(--card-back-foil)" stroke-width="0.55" stroke-dasharray="1.8 1.5" opacity="0.76"/>
      <text x="35" y="59" text-anchor="middle" font-family="'Playfair Display', Georgia, serif" font-size="21.5" font-weight="800" fill="var(--card-back-foil)">R</text>
      <!-- Stele cardinale sus / jos -->
      <polygon points="35,21.5 37.3,24.8 35,28.1 32.7,24.8" fill="var(--card-back-foil)" opacity="0.88"/>
      <polygon points="35,75.9 37.3,79.2 35,82.5 32.7,79.2" fill="var(--card-back-foil)" opacity="0.88"/>
    </svg>
  `;
}

const CARD_BACK_SVG_MARKUP = buildCardBackSvg();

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
  const cornerSuitSvg = renderSuitSvg(suit, 'card-suit-svg', false);
  let centerMarkup;
  if (value === 14) {
    centerMarkup = renderAceCenterMarkup(suit);
  } else if (value >= 11 && value <= 13) {
    centerMarkup = renderCourtCenterMarkup(suit, value);
  } else {
    centerMarkup = renderNumberCenterMarkup(suit, value);
  }

  el.innerHTML = `
    <span class="card-linen-frame" aria-hidden="true"></span>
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
