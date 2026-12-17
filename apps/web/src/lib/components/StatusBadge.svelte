<script lang="ts">
  import type { TeamStatus } from '@trailclock/rules';

  let { status }: { status: TeamStatus } = $props();
  const LABEL: Record<TeamStatus, [string, string]> = {
    'not-started': ['Not started', ''],
    'on-trail': ['On trail', 'info'],
    'in-checkpoint': ['In checkpoint', 'accent'],
    finished: ['Finished', 'ok'],
    scratched: ['Scratched', 'bad'],
    withdrawn: ['Withdrawn', 'bad'],
    disqualified: ['Disqualified', 'bad'],
  };
</script>

<span class="badge {LABEL[status][1]}">{LABEL[status][0]}</span>
