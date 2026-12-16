<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Camera, Copy, Download, FlipHorizontal2, MapPin, RefreshCw, X } from 'lucide-svelte';
	import {
		addressFor,
		mapFor,
		render,
		designs,
		type Design,
		type Place,
		type Photo
	} from './stamp';

	const action =
		'flex cursor-pointer min-h-11 items-center justify-center gap-2 rounded-lg border border-white/15 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50';
	const secondary = action + ' enabled:hover:bg-white/10';
	const primary = action + ' bg-emerald-400 text-zinc-950 enabled:hover:bg-emerald-300';
	let photo = $state.raw<Photo>();
	let place = $state.raw<Place>();
	let locating = $state(true);
	let gpsError = $state('');
	let message = $state('');
	let canvas: HTMLCanvasElement;
	let map = $state<HTMLCanvasElement>();
	let design = $state<Design>('Classic');
	let video = $state<HTMLVideoElement>();
	let stream = $state.raw<MediaStream>();
	let flipped = $state(false);
	let opening = $state(false);
	let disposed = false;
	let request: AbortController;
	let lastFix = 0;

	let ready = $derived(!!photo && !!place && !locating && !stream && !opening);

	function locate() {
		request?.abort();
		request = new AbortController();
		const { signal } = request;
		place = undefined;
		gpsError = '';
		message = '';
		locating = true;
		function failed(error?: GeolocationPositionError) {
			if (signal.aborted) return;
			locating = false;
			gpsError =
				error?.code === 1
					? 'Allow location in your browser’s site settings, then retry.'
					: 'Check your device location settings and retry over HTTPS.';
		}
		if (!navigator.geolocation) return failed();
		navigator.geolocation.getCurrentPosition(
			async ({ coords }) => {
				if (signal.aborted) return;
				lastFix = Date.now();
				const timer = setTimeout(() => request.abort(), 9000);
				const [address, tiles] = await Promise.all([
					addressFor(coords, signal).catch(() => ''),
					mapFor(coords, signal).catch(() => undefined)
				]);
				clearTimeout(timer);
				if (disposed || request.signal !== signal) return;
				place = {
					address,
					map: tiles,
					accuracy: Math.round(coords.accuracy),
					coords: coords.latitude.toFixed(6) + ', ' + coords.longitude.toFixed(6)
				};
				locating = false;
			},
			failed,
			{ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
		);
	}

	function closeCamera() {
		stream?.getTracks().forEach((track) => track.stop());
		stream = undefined;
	}

	onMount(() => {
		locate();
		return () => {
			disposed = true;
			request.abort();
			closeCamera();
		};
	});

	$effect(() => {
		if (photo) render(canvas, photo, design, place, flipped);
	});
	$effect(() => {
		if (place?.map) map?.getContext('2d')?.drawImage(place.map, 0, 0);
	});

	async function openCamera() {
		message = '';
		opening = true;
		try {
			const camera = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 } },
				audio: false
			});
			if (disposed) {
				camera.getTracks().forEach((track) => track.stop());
				return;
			}
			stream = camera;
			await tick();
			if (!video) return;
			video.srcObject = camera;
			await video.play();
		} catch {
			closeCamera();
			message = 'Camera unavailable. Allow camera access in your browser settings and try again.';
		} finally {
			opening = false;
		}
	}

	function capture() {
		if (!video?.videoWidth) return;
		const frame = document.createElement('canvas');
		frame.width = video.videoWidth;
		frame.height = video.videoHeight;
		frame.getContext('2d')!.drawImage(video, 0, 0);

		photo = { image: frame, time: new Date() };
		closeCamera();
		message = '';
		if (place && Date.now() - lastFix > 30000) locate();
	}

	function png() {
		return new Promise<Blob>((resolve, reject) =>
			canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image too large'))))
		);
	}
	async function copy() {
		try {
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
			message = 'Image copied!';
		} catch {
			message = 'Could not copy. Download the PNG instead.';
		}
	}
	async function download() {
		try {
			const link = document.createElement('a');
			link.href = URL.createObjectURL(await png());
			link.download = 'photo-' + photo!.time.getTime() + '.png';
			link.click();
			setTimeout(() => URL.revokeObjectURL(link.href), 30000);
			message = '';
		} catch {
			message = 'Export failed. Try taking another photo.';
		}
	}
</script>

<svelte:head>
	<title>Photo Timestamp | Safarudin</title>
	<meta
		name="description"
		content="Add your current GPS location, map and local time to a photo in your browser."
	/>
</svelte:head>

<section class="mx-auto max-w-6xl px-4 py-9 sm:px-8">
	<h1 class="text-4xl font-bold sm:text-5xl">Photo Timestamp</h1>
	<p class="mt-3 mb-7 text-zinc-400">
		Take a photo with your current location and local capture time.
	</p>
	<div class="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
		<div
			class="flex min-w-0 flex-col gap-4 rounded-xl border border-white/10 bg-white/5 p-4 sm:p-6"
		>
			<div class="flex items-center gap-2">
				<h2 class="text-xl">Photo preview</h2>
				{#if stream || photo}
					<button
						class="ml-auto flex cursor-pointer items-center gap-1.5 rounded-md border border-white/15 px-2 py-2 text-xs hover:bg-white/10 aria-pressed:border-emerald-400 aria-pressed:text-emerald-300"
						aria-pressed={flipped}
						onclick={() => {
							flipped = !flipped;
							message = '';
						}}
					>
						<FlipHorizontal2 size={16} />Fix mirror
					</button>
				{/if}
				{#if photo && !stream}
					<button
						class="cursor-pointer p-1"
						aria-label="Remove photo"
						onclick={() => {
							photo = undefined;
							canvas.width = 0;
							message = '';
						}}><X size={18} /></button
					>
				{/if}
			</div>
			<div
				class="relative grid min-h-64 flex-1 place-items-center overflow-hidden rounded-lg bg-black/50 sm:min-h-96"
			>
				<canvas
					class="absolute max-h-full max-w-full"
					hidden={!photo || !!stream}
					bind:this={canvas}
					aria-label="Stamped photo"
				></canvas>
				{#if stream}
					<video
						muted
						playsinline
						bind:this={video}
						style:transform={flipped ? 'scaleX(-1)' : 'none'}
						class="absolute max-h-full max-w-full"
					></video>
				{:else if !photo}
					<button
						class="flex cursor-pointer flex-col items-center gap-3 rounded-lg p-6 hover:text-emerald-300"
						disabled={opening}
						onclick={openCamera}
					>
						<Camera size={42} class="text-emerald-400" />
						{opening ? 'Opening camera…' : 'Open camera'}
					</button>
				{/if}
			</div>
			<fieldset>
				<legend class="mb-2 text-sm font-medium">Timestamp design</legend>
				<div class="grid grid-cols-3 gap-2">
					{#each designs as option (option)}
						<button
							class={secondary +
								' aria-pressed:border-emerald-400 aria-pressed:bg-emerald-400/10 aria-pressed:text-emerald-300'}
							aria-pressed={design === option}
							onclick={() => {
								design = option;
								message = '';
							}}>{option}</button
						>
					{/each}
				</div>
				<p class="mt-2 text-xs text-zinc-400">
					{design === 'Classic'
						? 'Mini map, address, coordinates and time'
						: design === 'Minimal'
							? 'Location and time in two lines'
							: 'Large clock with date, address and coordinates'}
				</p>
			</fieldset>
			<div class="grid grid-cols-2 gap-2">
				{#if stream}
					<button class={secondary} disabled={opening} onclick={closeCamera}>Cancel</button>
					<button class={primary} disabled={opening} onclick={capture}
						><Camera size={17} />Capture</button
					>
				{:else if photo}
					<button class={secondary + ' col-span-2'} disabled={opening} onclick={openCamera}
						><Camera size={17} />Retake</button
					>
					<button class={secondary} disabled={!ready} onclick={copy}
						><Copy size={17} />Copy Image</button
					>
					<button class={primary} disabled={!ready} onclick={download}
						><Download size={17} />Download</button
					>
				{/if}
			</div>
			<div role="status" class="text-sm text-emerald-300">{message}</div>
		</div>
		<div
			class="flex min-w-0 flex-col gap-4 rounded-xl border border-white/10 bg-white/5 p-4 sm:p-6"
		>
			<h2 class="flex items-center gap-2 text-xl">
				<MapPin class="text-emerald-400" size={20} />Location
			</h2>
			<div
				class="relative grid h-60 place-items-center overflow-hidden rounded-lg bg-zinc-900 text-center text-sm text-zinc-400"
				role="status"
			>
				{#if place?.map}
					<canvas
						width="384"
						height="384"
						class="absolute h-full w-full object-cover"
						bind:this={map}
						aria-label="Map centered on your location"
					></canvas>
				{:else}
					<span class="px-6"
						>{locating
							? 'Getting your location…'
							: gpsError || 'Map unavailable. The stamp will use coordinates.'}</span
					>
				{/if}
			</div>
			{#if place}
				<p class="text-sm">{place.address || 'Address unavailable. Using coordinates.'}</p>
				<div class="flex flex-wrap justify-between gap-2 font-mono text-sm text-emerald-300">
					<span>{place.coords}</span><span>±{place.accuracy} m</span>
				</div>
			{/if}
			<a
				class="text-xs text-zinc-400 underline"
				href="https://www.openstreetmap.org/copyright"
				target="_blank"
				rel="noreferrer">© OpenStreetMap contributors</a
			>
			<button class={secondary + ' mt-auto'} disabled={locating} onclick={locate}
				><RefreshCw size={16} />{gpsError ? 'Retry location' : 'Refresh location'}</button
			>
			<p class="text-xs leading-relaxed text-zinc-400">
				Photos stay on this device. OpenStreetMap and Nominatim receive location data for the map
				and address. Shared images include your location.
			</p>
		</div>
	</div>
</section>
