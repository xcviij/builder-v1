import argparse
import json
import subprocess
import threading
import webbrowser

import uvicorn


def tailscale_name() -> str:
    """This computer's private Tailscale address, such as desk.tail1234.ts.net."""
    try:
        r = subprocess.run(["tailscale", "status", "--json"], capture_output=True, text=True, timeout=15)
        status = json.loads(r.stdout)
    except FileNotFoundError:
        raise SystemExit("Tailscale is not installed on this computer.") from None
    except (subprocess.TimeoutExpired, json.JSONDecodeError):
        raise SystemExit("Tailscale did not answer. Run `tailscale status` to see why.") from None
    name = (status.get("Self") or {}).get("DNSName", "").rstrip(".").lower()
    if status.get("BackendState") != "Running" or not name:
        raise SystemExit("Tailscale is not connected, or MagicDNS is off. Run `sudo tailscale up` and try again.")
    return name


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m studio", description="Story Studio")
    ap.add_argument("--port", type=int, default=8321)
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--tailscale", action="store_true", help="also allow your own devices, through `tailscale serve`")
    args = ap.parse_args()
    from .server import store

    store.example()
    url = f"http://127.0.0.1:{args.port}"
    print(f"\n  Story Studio is running at {url}\n")
    if args.tailscale:
        from .server import ALLOWED_HOSTS

        name = tailscale_name()
        ALLOWED_HOSTS.add(name)
        print(f"  On your other devices: https://{name}\n"
              f"  (needs this once, in another terminal: sudo tailscale serve --bg {args.port})\n")
    if not args.no_browser:
        threading.Timer(1.2, webbrowser.open, [url]).start()
    # Always loopback: the app holds API keys and can spend money. `tailscale serve` connects from this machine.
    uvicorn.run("studio.server:app", host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
