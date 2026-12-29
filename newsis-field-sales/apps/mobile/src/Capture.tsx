import { rowError } from "../../../packages/sync-status";
import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Camera, CameraDirection } from "@capacitor/camera";
import { Geolocation } from "@capacitor/geolocation";
import {
	Camera as CameraIcon,
	CircleCheck,
	Crosshair,
	ScanBarcode,
	X,
} from "lucide-react";

import { useDesk } from "./desk";
export type Fix = { latitude: number; longitude: number; accuracy: number };

function samplePhoto() {
	const c = document.createElement("canvas");
	c.width = 260;
	c.height = 168;
	const ctx = c.getContext("2d");
	if (!ctx) throw new Error("No demo image available.");
	ctx.fillStyle = "#0c534a";
	ctx.fillRect(0, 0, 260, 168);
	ctx.fillStyle = "white";
	ctx.font = "bold 24px system-ui";
	ctx.fillText("DEMO PHOTO", 40, 90);
	return c.toDataURL("image/jpeg");
}

// Re-encode the displayed pixels to remove EXIF data and bound offline queue size.
function jpeg(source: HTMLVideoElement | HTMLImageElement) {
	const w = "videoWidth" in source ? source.videoWidth : source.naturalWidth;
	const h = "videoHeight" in source ? source.videoHeight : source.naturalHeight;
	if (!w || !h)
		throw new Error("Wait for the camera to focus, then try again.");
	const ratio = Math.min(1, 1280 / Math.max(w, h));
	const canvas = document.createElement("canvas");
	canvas.width = Math.round(w * ratio);
	canvas.height = Math.round(h * ratio);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("This device cannot process the photo.");
	ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
	return canvas.toDataURL("image/jpeg", 0.81);
}

type LensProps = {
	mode: "scan" | "front" | "rear";
	label: string;
	close: () => void;
	onValue: (value: string) => void;
};

function Lens({ mode, label, close, onValue }: LensProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const preview = useRef<HTMLVideoElement>(null);
	const [error, setError] = useState("");
	const [ready, setReady] = useState(false);
	const handler = useRef(onValue);
	useEffect(() => {
		handler.current = onValue;
	}, [onValue]);
	useEffect(() => {
		const panel = dialog.current;
		const previewElement = preview.current;
		if (!panel || !previewElement) return;
		const video = previewElement;
		let cancelled = false;
		let stream: MediaStream | undefined;
		let scanner: { stop: () => void } | undefined;
		function stop() {
			scanner?.stop();
			if (stream) for (const track of stream.getTracks()) track.stop();
			video.srcObject = null;
		}
		async function start() {
			if (Capacitor.isNativePlatform())
				await Camera.requestPermissions({ permissions: ["camera"] });
			if (cancelled) return;
			stream = await navigator.mediaDevices.getUserMedia({
				video: {
					facingMode: { ideal: mode === "front" ? "user" : "environment" },
					width: { ideal: 1280 },
				},
				audio: false,
			});
			if (cancelled) return stop();
			video.srcObject = stream;
			await video.play();
			if (cancelled) return stop();
			if (mode !== "scan") {
				setReady(true);
				return;
			}
			const { BrowserMultiFormatReader } = await import("@zxing/browser");
			if (cancelled) return;
			scanner = await new BrowserMultiFormatReader().decodeFromStream(
				stream,
				video,
				(result) => {
					if (!result || cancelled) return;
					cancelled = true;
					handler.current(result.getText());
				},
			);
			if (cancelled) stop();
		}
		panel.showModal();
		start().catch(() => {
			stop();
			if (!cancelled)
				setError("Camera unavailable. Allow camera access and try again.");
		});
		return () => {
			cancelled = true;
			stop();
			panel.close();
		};
	}, [mode]);
	return (
		<dialog
			className="nf-lens"
			ref={dialog}
			aria-label={label}
			onCancel={close}
		>
			<div className="nf-row">
				<h2>{label}</h2>
				<button type="button" aria-label="Close camera" onClick={close}>
					<X />
				</button>
			</div>
			{error && <p role="alert">{error}</p>}
			<video
				aria-label="Live camera"
				ref={preview}
				muted
				playsInline
				style={{ transform: mode === "front" ? "scaleX(-1)" : undefined }}
			/>
			{mode === "scan" ? (
				<p>Keep one barcode in view. Close to type the code instead.</p>
			) : (
				<button
					type="button"
					className="nf-primary"
					disabled={!ready}
					onClick={() => {
						try {
							if (preview.current) onValue(jpeg(preview.current));
						} catch {
							setError("Hold the camera steady and retake the photo.");
						}
					}}
				>
					<CameraIcon />
					Capture
				</button>
			)}
		</dialog>
	);
}

export function Barcode({ onCode }: { onCode: (value: string) => void }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button
				type="button"
				className="nf-square"
				aria-label="Scan barcode"
				onClick={() => setOpen(true)}
			>
				<ScanBarcode />
			</button>
			{open && (
				<Lens
					mode="scan"
					label="Scan barcode"
					close={() => setOpen(false)}
					onValue={(code) => {
						setOpen(false);
						onCode(code);
					}}
				/>
			)}
		</>
	);
}

const retake = (label: string) =>
	`Retake ${label.replace(/^(?:Take|Photograph) (?:a )?/, "").replace(" (optional)", "")}`;

export function Photo({
	value,
	onChange,
	label,
	selfie = false,
}: {
	value: string;
	onChange: (v: string) => void;
	label: string;
	selfie?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const { demo } = useDesk();
	async function capture() {
		if (demo) {
			onChange(samplePhoto());
			return;
		}
		setError("");
		if (!Capacitor.isNativePlatform()) {
			setOpen(true);
			return;
		}
		setBusy(true);
		try {
			const result = await Camera.takePhoto({
				quality: 85,
				saveToGallery: false,
				cameraDirection: selfie ? CameraDirection.Front : CameraDirection.Rear,
			});
			const img = new Image();
			if (!result.webPath) throw new Error("No photo returned");
			img.src = result.webPath;
			await img.decode();
			onChange(jpeg(img));
		} catch {
			setError("Photo unavailable. Allow camera access and take a new photo.");
		} finally {
			setBusy(false);
		}
	}
	return (
		<div>
			<button
				className={`nf-capture${value ? " done" : ""}`}
				type="button"
				disabled={busy}
				onClick={capture}
			>
				{value ? (
					<img alt="" width="44" height="44" src={value} />
				) : (
					<CameraIcon />
				)}
				{demo ? "Demo · " : ""}
				{busy ? "Opening camera…" : value ? retake(label) : label}
				{value && !busy && <CircleCheck className="nf-tick" size={20} />}
			</button>
			{error && <p role="alert">{error}</p>}
			{open && (
				<Lens
					mode={selfie ? "front" : "rear"}
					label={label}
					close={() => setOpen(false)}
					onValue={(v) => {
						onChange(v);
						setOpen(false);
					}}
				/>
			)}
		</div>
	);
}

export function Location({
	value,
	onChange,
}: {
	value?: Fix;
	onChange: (v: Fix) => void;
}) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const { demo } = useDesk();
	async function locate() {
		if (demo) {
			onChange({ latitude: 7.2906, longitude: 80.6337, accuracy: 10 });
			return;
		}
		setError("");
		setBusy(true);
		try {
			const { coords } = await Geolocation.getCurrentPosition({
				enableHighAccuracy: true,
				maximumAge: 0,
				timeout: 20000,
			});
			onChange({
				latitude: coords.latitude,
				longitude: coords.longitude,
				accuracy: coords.accuracy,
			});
		} catch {
			setError(
				"No location fix. Enable precise location and try again outdoors.",
			);
		} finally {
			setBusy(false);
		}
	}
	return (
		<div>
			<button
				className={`nf-capture${value ? " done" : ""}`}
				type="button"
				disabled={busy}
				onClick={locate}
			>
				<Crosshair />
				{demo ? "Demo · " : ""}
				{busy
					? "Finding location…"
					: value
						? `Refresh location · ±${Math.ceil(value.accuracy)} m`
						: "Capture GPS location"}
				{value && !busy && <CircleCheck className="nf-tick" size={20} />}
			</button>
			{error && <p role="alert">{error}</p>}
		</div>
	);
}

export function VehicleLoad() {
	const { state, queue, dispatch, run, busy, done } = useDesk();
	const [counts, setCounts] = useState<Record<string, string>>({});
	const [search, setSearch] = useState("");
	const [open, setOpen] = useState(false);
	const depot = state.policy?.depot;
	if (!state.sessionId || state.readOnly || !depot) return null;
	const lines = Object.entries(counts).filter(([, value]) => value !== "")
		.map(([sku, value]) => ({ sku, qty: Number(value) }));
	const invalid = lines.some(({ sku, qty }) => !Number.isInteger(qty) || qty < 1 ||
		qty > Math.min(100000, depot.available[sku] ?? 0));
	const loads = state.events.filter(e => e.type === "load" && e.sessionId === state.sessionId).reverse();
	return <section className="nf-card nf-stack">
		<details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
			<summary>Load vehicle</summary>
			{open && <form className="nf-stack" onSubmit={e => {
				e.preventDefault();
				if (invalid || !lines.length || lines.length > 200 || busy) return;
				run(async () => {
					const event = await dispatch("load", { source: depot.source, destination: state.warehouse, lines });
					setOpen(false);
					setCounts({});
					setSearch("");
					done("Pending Sync · " + event.id, "Stock");
				});
			}}>
				<label>Source warehouse<select disabled><option>{depot.source}</option></select></label>
				<label>Assigned vehicle<select disabled><option>{state.warehouse}</option></select></label>
				<small>{depot.immediate ? "Posts after ERPNext validation." : "Warehouse approval required during this shift."} Only posted loads increase vehicle stock.</small>
				<label>Find depot items<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
				{state.products.filter(p => Object.hasOwn(depot.available, p.sku) &&
					(counts[p.sku] || (p.sku + " " + p.name).toLowerCase().includes(search.trim().toLowerCase())))
					.map(p => <label key={p.sku}>
						{p.name} · {p.sku} · {depot.available[p.sku]} available
						<input type="number" inputMode="numeric" min={1} max={Math.min(100000, depot.available[p.sku])}
							disabled={!depot.available[p.sku] && !counts[p.sku]} placeholder="Quantity"
							value={counts[p.sku] ?? ""} onChange={e => setCounts({ ...counts, [p.sku]: e.target.value })} />
					</label>)}
				{invalid && <span role="alert">Insufficient depot stock or invalid quantity. Enter whole units within the available stock.</span>}
				{lines.length > 200 && <span role="alert">Select up to 200 items.</span>}
				<button type="submit" className="nf-primary" disabled={busy || invalid || !lines.length || lines.length > 200}>
					Submit load · {lines.length} items · {lines.reduce((sum, l) => sum + l.qty, 0)} units
				</button>
			</form>}
		</details>
		{loads.map(e => {
			if (e.type !== "load") return null;
			const row = queue.find(q => q.id === e.id);
			const notice = state.policy?.notices?.find(n => n.kind === "vehicle_load" && n.id === e.id);
			const posted = notice?.result || (row?.status === "Synced" && row.reference !== e.id && row.reference);
			const status = posted ? "Posted · " + posted : notice?.state === "Rejected" ? "Rejected · " + notice.reason :
				row?.status === "Synced" ? "Awaiting warehouse approval" : (row && rowError(row)) || "Pending Sync";
			return <div key={e.id} style={{ overflowWrap: "anywhere" }} role="status">
				<strong>{status}</strong>
				<div>{e.payload.lines.map(l => l.sku + " × " + l.qty).join(", ")}</div>
				<small>Load reference · {e.id}</small>
			</div>;
		})}
	</section>;
}
