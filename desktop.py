import threading, time
import uvicorn
import webview

def run_server():
    uvicorn.run("app:app", host="127.0.0.1", port=8765, log_level="warning")

if __name__ == "__main__":
    threading.Thread(target=run_server, daemon=True).start()
    time.sleep(1.2)
    webview.create_window("NOIR Music", "http://127.0.0.1:8765", width=1280, height=820, min_size=(900,600))
    webview.start()
