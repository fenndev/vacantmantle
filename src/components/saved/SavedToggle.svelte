<script lang="ts">
  import { onMount } from "svelte";
  import {
    SAVED_KEY,
    readSaved,
    writeSaved,
    toggleSaved,
  } from "../../lib/saved";
  let { slug, name }: { slug: string; name: string } = $props();
  let ready = $state(false);
  let available = $state(false);
  let ids = $state<string[]>([]);
  const saved = $derived(ids.includes(slug));
  function refresh() {
    const result = readSaved();
    ids = result.ids;
    available = result.available;
  }
  function toggle() {
    const next = toggleSaved(ids, slug);
    if (writeSaved(next)) ids = next;
    else available = false;
  }
  onMount(() => {
    refresh();
    ready = true;
    const changed = (event: StorageEvent) => {
      if (event.key === SAVED_KEY || event.key === null) refresh();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", refresh);
    };
  });
</script>

<div hidden={!ready} class="saved-toggle">
  <button
    type="button"
    class="comic-button button-secondary"
    aria-pressed={saved}
    aria-label={saved
      ? `Remove ${name} from saved characters`
      : `Save ${name} on this device`}
    disabled={!available}
    onclick={toggle}>{saved ? "Saved · Remove" : "Save on this device"}</button
  >
  <p>On this device only. No account or cross-device sync.</p>
  <p role="status">
    {available
      ? ""
      : "Saving is unavailable in this browser. You can still browse every dossier."}
  </p>
</div>

<style>
  .saved-toggle {
    margin-block: 1rem;
  }
  p {
    margin-top: 0.5rem;
    font-size: 0.875rem;
  }
</style>
