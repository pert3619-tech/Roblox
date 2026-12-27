"""Persistent local worker for Chatterbox Multilingual V3."""

import contextlib
import json
import os
import sys
import traceback


def send(payload):
    sys.__stdout__.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.__stdout__.flush()


def main():
    with contextlib.redirect_stdout(sys.stderr):
        import torch
        import torchaudio
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        torch.set_num_threads(max(1, min(8, os.cpu_count() or 1)))
        # This archived loader checks the literal string "cpu" before loading weights.
        model = ChatterboxMultilingualTTS.from_pretrained(device="cpu", t3_model="v3")

    send({"ready": True})
    for raw in sys.stdin:
        try:
            request = json.loads(raw)
            text = str(request["text"])
            # Normalize typographic punctuation before Chatterbox's tokenizer. This also keeps
            # English dialogue quotes from triggering tokenizers' TextInputSequence error.
            text = text.translate(str.maketrans({
                "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
                "\u2013": "-", "\u2014": "-", "\u2026": "...",
            }))
            # The bundled tokenizer rejects some Unicode punctuation despite accepting Python
            # strings. The scripts are English, so keep only ASCII after punctuation mapping.
            text = text.encode("ascii", "ignore").decode("ascii")
            language = str(request.get("language", "en"))
            output = os.path.abspath(request["output"])
            voice = request.get("voice", "default")
            prompt = None if voice in (None, "", "default") else os.path.abspath(str(voice))
            if prompt and not os.path.isfile(prompt):
                raise FileNotFoundError(f"Chatterbox voice reference not found: {prompt}")

            with contextlib.redirect_stdout(sys.stderr):
                wav = model.generate(text, language_id=language, audio_prompt_path=prompt)
                torchaudio.save(output, wav.detach().cpu(), model.sr)
            send({"ok": True, "output": output})
        except Exception as error:
            traceback.print_exc(file=sys.stderr)
            send({"ok": False, "error": str(error)})


if __name__ == "__main__":
    main()
