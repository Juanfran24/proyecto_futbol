export type IconName = 'ball' | 'users' | 'play' | 'cash' | 'book' | 'chat' | 'clock' | 'pin' | 'arrow' | 'check' | 'plus' | 'search' | 'lock' | 'refresh' | 'shield';

const paths: Record<Exclude<IconName, 'ball'>, string[]> = {
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M16 3a4 4 0 0 1 0 8', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0'],
  play: ['m9 5 11 7-11 7V5Z'],
  cash: ['M3 5h18v14H3z', 'M3 9a4 4 0 0 0 4-4m10 0a4 4 0 0 0 4 4M3 15a4 4 0 0 1 4 4m10 0a4 4 0 0 1 4-4', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  book: ['M5 3h14v18H5z', 'M9 7h6M9 11h6M9 15h4M3 7h4M3 12h4M3 17h4'],
  chat: ['M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z', 'M8 11h8m-8 4h5'],
  clock: ['M12 8v4l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0'],
  pin: ['M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z', 'M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  arrow: ['M5 12h14m-6-6 6 6-6 6'],
  check: ['m5 12 4 4L19 6'],
  plus: ['M12 5v14M5 12h14'],
  search: ['M21 21l-5-5', 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0'],
  lock: ['M5 10h14v11H5z', 'M8 10V6a4 4 0 0 1 8 0v4M12 14v3'],
  refresh: ['M20 7v5h-5M4 17v-5h5', 'M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1'],
  shield: ['M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7l-9-4Z', 'm8 12 3 3 5-6']
};

export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return <svg className={`icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{name === 'ball' ? <><circle cx="12" cy="12" r="10" /><path d="m12 7 5 3.6-1.9 5.9H8.9L7 10.6 12 7Zm0-5v5M2.5 9l4.5 1.6m10 0L21.5 9M6 20l2.9-3.5M18 20l-2.9-3.5" /></> : paths[name].map((d, i) => <path key={i} d={d} />)}</svg>;
}
