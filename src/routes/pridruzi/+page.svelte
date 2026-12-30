<script lang="ts">
	// The join link's address, `/pridruzi#kod=…`. Without a session the layout shows the way in
	// instead of this page. With one, as when the iPhone's Home Screen app opens the address it was added from,
	// with a code long used, it goes home.
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';

	onMount(() => void goto('/', { replaceState: true }));
</script>
