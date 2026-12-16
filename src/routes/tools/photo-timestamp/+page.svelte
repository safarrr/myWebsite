<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Camera, Copy, Download, ImagePlus, MapPin, RefreshCw, Upload, X } from 'lucide-svelte';
	import { addressFor, mapFor, render, type Place, type Photo } from './stamp';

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
	let input: HTMLInputElement;
	let video = $state<HTMLVideoElement>();
	let stream = $state.raw<MediaStream>();
	let opening = $state(false);
	let disposed = false;
	let request: AbortController;
	let lastFix = 0;
	let selection = 0;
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
		if (photo) render(canvas, photo, place);
	});
	$effect(() => {
		if (place?.map) map?.getContext('2d')?.drawImage(place.map, 0, 0);
	});

	function setPhoto(image: Photo['image'], time: Date) {
		closeCamera();
		message = '';
		photo = { image, time };
		if (place && Date.now() - lastFix > 30000) locate();
	}

	async function load(file?: File) {
		if (!file || opening) return;
		const id = ++selection;
		const time = new Date();
		const url = URL.createObjectURL(file);
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			if (id === selection && !disposed) setPhoto(image, time);
		} catch {
			if (id === selection) message = 'Could not open this image. Try a JPG or PNG.';
		} finally {
			URL.revokeObjectURL(url);
		}
	}

	async function openCamera() {
		selection++;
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
			message = 'Camera unavailable. Allow camera access or upload a photo.';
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
		selection++;
		setPhoto(frame, new Date());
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
			message = 'Export failed. Try a smaller image.';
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

<svelte:window
	onpaste={(event) =>
		load(
			Array.from(event.clipboardData?.files ?? []).find((file) => file.type.startsWith('image/'))
		)}
/>

<section class="mx-auto max-w-6xl px-4 py-9 sm:px-8">
	<h1 class="text-4xl font-bold sm:text-5xl">Photo Timestamp</h1>
	<p class="mt-3 mb-7 text-zinc-400">
		Use your current location and the local time when you add the photo.
	</p>
	<div class="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
		<div
			class="flex min-w-0 flex-col gap-4 rounded-xl border border-white/10 bg-white/5 p-4 sm:p-6"
		>
			<h2 class="flex items-center gap-2 text-xl">
				Photo preview
				{#if photo && !stream}
					<button
						class="ml-auto"
						aria-label="Remove photo"
						onclick={() => {
							selection++;
							photo = undefined;
							canvas.width = 0;
							message = '';
						}}><X size={18} /></button
					>
				{/if}
			</h2>
			<input
				type="file"
				hidden
				accept="image/*"
				bind:this={input}
				onchange={() => {
					load(input.files?.[0]);
					input.value = '';
				}}
			/>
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
					<video muted playsinline bind:this={video} class="absolute max-h-full max-w-full"></video>
				{:else}
					<button
						class="absolute inset-0 flex w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-zinc-700 hover:border-emerald-400"
						aria-label="Choose or drop a photo"
						onclick={() => input.click()}
						ondragover={(event) => event.preventDefault()}
						ondrop={(event) => {
							event.preventDefault();
							load(event.dataTransfer?.files[0]);
						}}
					>
						{#if !photo}
							<ImagePlus size={40} class="text-emerald-400" />
							<span>Drop a photo or click to upload</span>
							<span class="text-sm text-zinc-400">You can also paste an image</span>
						{/if}
					</button>
				{/if}
			</div>
			<div class="grid grid-cols-2 gap-2">
				{#if stream}
					<button class={secondary} disabled={opening} onclick={closeCamera}>Cancel</button>
					<button class={primary} disabled={opening} onclick={capture}
						><Camera size={17} />Capture</button
					>
				{:else}
					<button class={secondary} disabled={opening} onclick={() => input.click()}
						><Upload size={17} />Upload</button
					>
					<button class={secondary} disabled={opening} onclick={openCamera}
						><Camera size={17} />Camera</button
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
				and address. Shared images include your coordinates.
			</p>
		</div>
	</div>
</section>
