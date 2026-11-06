<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import {
    EMPTY_STATE,
    facetOptions,
    filterRoster,
    parseRosterQuery,
    serializeRosterQuery,
    type RosterEntry,
    type RosterState,
  } from "../../lib/roster";
  import {
    SAVED_KEY,
    readSaved,
    writeSaved,
    toggleSaved,
  } from "../../lib/saved";
  import { countryName, STATUS_LABELS } from "../../lib/format";

  let {
    entries,
    children,
    clear,
    empty,
  }: {
    entries: RosterEntry[];
    children: Snippet;
    clear: Snippet;
    empty: Snippet;
  } = $props();
  let filtersState = $state<RosterState>({ ...EMPTY_STATE });
  let ready = $state(false);
  let savedIds = $state<string[]>([]);
  let canSave = $state(false);
  let savedOnly = $state(false);
  let cardContainer: HTMLDivElement | undefined = $state();
  let pendingSearch: ReturnType<typeof setTimeout> | undefined;
  const facets = $derived(facetOptions(entries));
  const filtered = $derived(filterRoster(entries, filtersState));
  const results = $derived(
    savedOnly
      ? filtered.filter((entry) => savedIds.includes(entry.slug))
      : filtered,
  );

  // Cards are server-rendered with the shared Astro UI components. Keep that
  // static slot intact through hydration; the island owns their visibility.
  $effect(() => {
    const visible = new Set(results.map((entry) => entry.slug));
    cardContainer
      ?.querySelectorAll<HTMLLIElement>("[data-roster-slug]")
      .forEach((card) => {
        card.hidden = !visible.has(card.dataset.rosterSlug ?? "");
      });
    cardContainer
      ?.querySelectorAll<HTMLButtonElement>("button[data-save-slug]")
      .forEach((button) => {
        const selected = savedIds.includes(button.dataset.saveSlug ?? "");
        button.disabled = !canSave;
        button.setAttribute("aria-pressed", String(selected));
        button.setAttribute(
          "aria-label",
          selected
            ? `Remove ${button.dataset.saveName} from saved characters`
            : `Save ${button.dataset.saveName} on this device`,
        );
        button.textContent = selected
          ? "Saved · Remove"
          : "Save on this device";
        const wrapper = button.closest<HTMLElement>("[data-saved-control]");
        if (wrapper) wrapper.hidden = !ready;
      });
  });

  function cancelPendingSearch() {
    clearTimeout(pendingSearch);
    pendingSearch = undefined;
  }

  function syncUrl() {
    cancelPendingSearch();
    const url = new URL(window.location.href);
    url.search = serializeRosterQuery(filtersState);
    if (url.href !== window.location.href)
      window.history.pushState(null, "", url);
  }

  function update(patch: Partial<RosterState>) {
    filtersState = { ...filtersState, ...patch };
    syncUrl();
  }

  function search(value: string) {
    filtersState = { ...filtersState, q: value.slice(0, 100) };
    cancelPendingSearch();
    // Group a burst of typing into one history entry, without delaying results.
    pendingSearch = setTimeout(syncUrl, 300);
  }

  function clearFilters(event: Event) {
    event.preventDefault();
    savedOnly = false;
    update({ ...EMPTY_STATE });
  }

  function refreshSaved() {
    const result = readSaved();
    savedIds = result.ids;
    canSave = result.available;
    if (!canSave) savedOnly = false;
  }
  function saveClick(event: MouseEvent) {
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-save-slug]")
        : null;
    if (!button || !canSave) return;
    const next = toggleSaved(savedIds, button.dataset.saveSlug ?? "");
    if (writeSaved(next)) {
      const removingFromView =
        savedOnly && savedIds.includes(button.dataset.saveSlug ?? "");
      savedIds = next;
      if (removingFromView)
        document.querySelector<HTMLInputElement>("#saved-only")?.focus();
    } else {
      canSave = false;
      savedOnly = false;
    }
  }
  onMount(() => {
    function restore() {
      cancelPendingSearch();
      filtersState = parseRosterQuery(
        new URLSearchParams(window.location.search),
      );
    }
    restore();
    refreshSaved();
    ready = true;
    const storageChanged = (event: StorageEvent) => {
      if (event.key === SAVED_KEY || event.key === null) refreshSaved();
    };
    const container = cardContainer;
    container?.addEventListener("click", saveClick);
    window.addEventListener("storage", storageChanged);
    window.addEventListener("pageshow", refreshSaved);
    window.addEventListener("popstate", restore);
    return () => {
      cancelPendingSearch();
      window.removeEventListener("popstate", restore);
      window.removeEventListener("storage", storageChanged);
      window.removeEventListener("pageshow", refreshSaved);
      container?.removeEventListener("click", saveClick);
    };
  });
</script>

<form
  onsubmit={(event) => {
    event.preventDefault();
    syncUrl();
  }}
  onreset={clearFilters}
  aria-label="Filter the roster"
>
  <fieldset disabled={!ready}>
    <legend>Find your next story</legend>
    <div class="search-field">
      <label for="roster-search">Search names, aliases and summaries</label>
      <input
        id="roster-search"
        name="q"
        type="search"
        maxlength="100"
        value={filtersState.q}
        oninput={(event) => search(event.currentTarget.value)}
        placeholder="Try a name or an idea…"
        aria-controls="roster-results"
      />
    </div>
    <div class="filters">
      <div>
        <label for="roster-country">Country of origin</label><select
          id="roster-country"
          name="country"
          value={filtersState.country ?? ""}
          onchange={(event) =>
            update({ country: event.currentTarget.value || null })}
          ><option value="">All countries</option
          >{#each facets.countries as option}<option value={option.value}
              >{countryName(option.value)} ({option.count})</option
            >{/each}</select
        >
      </div>
      <div>
        <label for="roster-decade">Debut decade</label><select
          id="roster-decade"
          name="decade"
          value={filtersState.decade ?? ""}
          onchange={(event) =>
            update({
              decade: event.currentTarget.value
                ? Number(event.currentTarget.value)
                : null,
            })}
          ><option value="">All decades</option
          >{#each facets.decades as option}<option value={option.value}
              >{option.value}s ({option.count})</option
            >{/each}</select
        >
      </div>
      <div>
        <label for="roster-archetype">Archetype</label><select
          id="roster-archetype"
          name="archetype"
          value={filtersState.archetype ?? ""}
          onchange={(event) =>
            update({
              archetype: parseRosterQuery(
                new URLSearchParams({ archetype: event.currentTarget.value }),
              ).archetype,
            })}
          ><option value="">All archetypes</option
          >{#each facets.archetypes as option}<option value={option.value}
              >{option.value.replaceAll("-", " ")} ({option.count})</option
            >{/each}</select
        >
      </div>
      <div>
        <label for="roster-status">Pilot research status</label><select
          id="roster-status"
          name="status"
          value={filtersState.status ?? ""}
          onchange={(event) =>
            update({
              status: parseRosterQuery(
                new URLSearchParams({ status: event.currentTarget.value }),
              ).status,
            })}
          ><option value="">All statuses</option
          >{#each facets.statuses as option}<option value={option.value}
              >{STATUS_LABELS[option.value]} ({option.count})</option
            >{/each}</select
        >
      </div>
      <div>
        <label for="roster-cases">Research cases</label><select
          id="roster-cases"
          name="cases"
          value={filtersState.cases}
          onchange={(event) =>
            update({
              cases: parseRosterQuery(
                new URLSearchParams({ cases: event.currentTarget.value }),
              ).cases,
            })}
          ><option value="include">Include research cases</option><option
            value="exclude">Exclude research cases</option
          ><option value="only">Research cases only</option></select
        >
      </div>
    </div>
    <div hidden={!ready} class="saved-filter">
      <label
        ><input
          id="saved-only"
          type="checkbox"
          bind:checked={savedOnly}
          disabled={!canSave}
        /> Saved on this device only</label
      >
      <p>Saved in this browser. No account or cross-device sync.</p>
      <p role="status">
        {canSave
          ? ""
          : "Saving is unavailable in this browser. You can still browse every dossier."}
      </p>
    </div>
    <p class="filter-note">
      Filters combine. Research status matches any assessed territory; country
      of origin is separate from rights territory.
    </p>
    {@render clear()}
  </fieldset>
</form>
<p class="result-count" role="status" aria-live="polite" aria-atomic="true">
  {results.length}
  {results.length === 1 ? "character" : "characters"} found
</p>
<div id="roster-results" bind:this={cardContainer}>
  {@render children()}
</div>
<div hidden={results.length !== 0} class="empty-state">
  {@render empty()}
</div>

<style>
  form {
    margin-block: 2rem;
    padding: clamp(1rem, 3vw, 2rem);
    border: 3px solid var(--color-ink);
    background: var(--color-paper-deep);
    box-shadow: var(--shadow-panel-sm);
  }
  fieldset {
    min-width: 0;
  }
  legend {
    font: 2rem/1.1 var(--font-display);
    margin-bottom: 1.25rem;
  }
  label {
    display: block;
    font-weight: 700;
    margin-bottom: 0.4rem;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
    min-height: 48px;
    padding: 0.6rem;
    border: 2px solid var(--color-ink);
    background: var(--color-paper);
    color: var(--color-ink);
    border-radius: 0;
  }
  .saved-filter {
    margin-top: 1.5rem;
  }
  .saved-filter label {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 44px;
  }
  .saved-filter input {
    width: 24px;
    height: 24px;
    min-height: 24px;
    flex: 0 0 24px;
    accent-color: var(--color-ink);
  }
  .saved-filter p {
    font-size: 0.9rem;
  }
  .search-field {
    margin-bottom: 1.25rem;
  }
  .filters {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1rem;
  }
  .filter-note {
    margin-block: 1.5rem;
    max-width: 70ch;
  }
  .result-count {
    display: inline-block;
    padding: 0.4rem 0.75rem;
    margin-block: 0.5rem 1.5rem;
    font-weight: 700;
    background: var(--color-yellow);
    color: var(--color-ink);
    border: 2px solid var(--color-ink);
  }
  .empty-state {
    max-width: 44rem;
  }
  @media (max-width: 47rem) {
    .filters {
      grid-template-columns: 1fr;
    }
  }
</style>
