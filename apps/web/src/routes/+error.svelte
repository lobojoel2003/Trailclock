<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
</script>

<div class="page">
  <div class="empty card">
    <h1>{page.status === 404 ? 'Page not found' : 'Something went wrong'}</h1>
    <p class="muted">{page.error?.message}</p>
    <a class="btn primary" href={resolve('/')}>Back to Trailclock</a>
  </div>
</div>
