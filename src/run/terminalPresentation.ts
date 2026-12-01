/**
 * Small dependency-free terminal presentation layer for ECN's public demos.
 *
 * Colour is progressive enhancement: interactive terminals get ANSI colour;
 * redirected output, TERM=dumb, and NO_COLOR stay plain. FORCE_COLOR=1 is
 * available for screenshots and automated presentation checks.
 */

export type Tone = 'cyan' | 'blue' | 'green' | 'yellow' | 'magenta' | 'red' | 'white' | 'dim';

const forceColor = process.env.FORCE_COLOR === '1' || process.env.FORCE_COLOR === 'true';
const noColor = process.env.NO_COLOR !== undefined && !forceColor;
const colorEnabled = !noColor
  && process.env.FORCE_COLOR !== '0'
  && (forceColor || (process.env.TERM !== 'dumb' && process.stdout.isTTY === true));

const CODES: Record<Tone | 'bold' | 'reset', string> = {
  cyan: '\u001b[36m',
  blue: '\u001b[34m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  magenta: '\u001b[35m',
  red: '\u001b[31m',
  white: '\u001b[37m',
  dim: '\u001b[2m',
  bold: '\u001b[1m',
  reset: '\u001b[0m',
};

export function paint(text: string, tone: Tone, bold = false): string {
  if (!colorEnabled) return text;
  return `${bold ? CODES.bold : ''}${CODES[tone]}${text}${CODES.reset}`;
}

export const strong = (text: string, tone: Tone = 'white'): string => paint(text, tone, true);
export const muted = (text: string): string => paint(text, 'dim');
export const success = (text: string): string => paint(text, 'green', true);
export const caution = (text: string): string => paint(text, 'yellow', true);
export const failure = (text: string): string => paint(text, 'red', true);

export function statusBadge(label: string, tone: Tone): string {
  return paint(label, tone, true);
}

/** A readable public hero inspired by the original classical POC banner. */
export function printEcnHero(scope: string, width = 92): void {
  const inner = width - 4;
  const border = paint(`╔${'═'.repeat(width - 2)}╗`, 'cyan', true);
  const bottom = paint(`╚${'═'.repeat(width - 2)}╝`, 'cyan', true);
  const line = (content = '', tone: Tone = 'white', bold = false): void => {
    const clipped = content.length > inner ? `${content.slice(0, inner - 1)}…` : content;
    const padded = `  ${clipped.padEnd(inner)}  `;
    console.log(`${paint('║', 'cyan', true)}${paint(padded, tone, bold)}${paint('║', 'cyan', true)}`);
  };

  console.log(`\n${border}`);
  line();
  line('ECN — A SYMBOLIC SYSTEM THAT LEARNS FROM FAILURE', 'cyan', true);
  line(scope, 'white', true);
  line();
  line('ECN asks whether a machine can build and reuse some of its own reasoning tools', 'white');
  line('instead of being handed every rule in advance.', 'white');
  line();
  line('TRY A TASK  →  HIT A WALL  →  BUILD CANDIDATES  →  CHECK THEM  →  REUSE SURVIVORS', 'magenta', true);
  line();
  line('A wall is useful evidence: it tells ECN exactly what its present tools cannot do.', 'dim');
  line();
  console.log(bottom);
}

export function printSection(title: string, subtitle?: string, width = 92): void {
  console.log(`\n${paint('─'.repeat(width), 'blue')}`);
  console.log(strong(title, 'cyan'));
  if (subtitle) console.log(muted(subtitle));
  console.log(`${paint('─'.repeat(width), 'blue')}\n`);
}

export function printBanner(title: string, subtitle?: string, width = 92, tone: Tone = 'cyan'): void {
  console.log(`\n${paint('═'.repeat(width), tone, true)}`);
  console.log(strong(title, tone));
  if (subtitle) console.log(subtitle);
  console.log(`${paint('═'.repeat(width), tone, true)}\n`);
}

export function coloursAreEnabled(): boolean {
  return colorEnabled;
}
