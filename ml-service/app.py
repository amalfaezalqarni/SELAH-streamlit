"""SELAH's Python service: voice analysis and PDF reports."""

import json
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from typing import Annotated

from fastapi import FastAPI, Form, HTTPException, Response, UploadFile
from pydantic import TypeAdapter

from report_pdf import Report, build_pdf
from voice import Segment, analyse

app = FastAPI(title="SELAH voice service")


Segments = TypeAdapter(list[Segment])


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/voice")
def voice(audio: UploadFile, segments: Annotated[str, Form()]):
    """`audio` is raw 16 kHz mono PCM. `segments` lists the customer's speech."""
    try:
        wanted = Segments.validate_python(json.loads(segments))
    except ValueError as error:
        raise HTTPException(422, "Invalid segments") from error
    # A process of its own gives all of its memory back when it ends. The other
    # models need it.
    with ProcessPoolExecutor(1, mp_context=get_context("spawn")) as pool:
        return pool.submit(analyse, audio.file.read(), wanted).result()


@app.post("/report.pdf")
def report_pdf(report: Report):
    return Response(build_pdf(report), media_type="application/pdf")
