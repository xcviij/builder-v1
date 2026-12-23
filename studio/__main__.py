import argparse
import threading
import webbrowser

import uvicorn


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m studio", description="Story Studio")
    ap.add_argument("--port", type=int, default=8321)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    url = f"http://127.0.0.1:{args.port}"
    print(f"\n  Story Studio is running at {url}\n")
    if not args.no_browser:
        threading.Timer(1.2, webbrowser.open, [url]).start()
    # Loopback only: the app holds API keys and can spend money.
    uvicorn.run("studio.server:app", host="127.0.0.1", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
