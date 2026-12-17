<script lang="ts">
  let { size = 36, title = 'Trailclock' }: { size?: number; title?: string } = $props();
  const uid = `tc-${Math.random().toString(36).slice(2, 8)}`;
</script>

<svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title}>
  <defs>
    <linearGradient id="{uid}-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#16456b" />
      <stop offset="1" stop-color="#061523" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="15" fill="url(#{uid}-bg)" />
  <path
    d="M7 26c4-7 10-11 18-12"
    stroke="#3fcf8e"
    stroke-opacity=".5"
    stroke-width="3"
    fill="none"
    stroke-linecap="round"
  />
  <rect x="27.5" y="6.5" width="9" height="5.5" rx="2" fill="#e9f3fb" />
  <circle cx="32" cy="35" r="19" fill="none" stroke="#e9f3fb" stroke-width="4.2" />
  <path d="M32 20.5v3.5M46.5 35H43M32 49.5V46M17.5 35H21" stroke="#8cc4ea" stroke-width="2.6" stroke-linecap="round" />
  <path
    d="M21.5 45.5c3.2-2.6 2.4-5.6 5.4-6.9 2.6-1.1 4.3.1 5.1-3.6"
    fill="none"
    stroke="#f26a21"
    stroke-width="3.6"
    stroke-linecap="round"
    stroke-dasharray="0.1 5.2"
  />
  <path d="M32 35l8.5-8.5" stroke="#f26a21" stroke-width="4" stroke-linecap="round" />
  <circle cx="32" cy="35" r="3.4" fill="#f26a21" stroke="#e9f3fb" stroke-width="1.6" />
</svg>
