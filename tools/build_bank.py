"""Genera app/src/main/assets/questions.js desde data/bank.json.

Uso:  python3 tools/build_bank.py

- Excluye las preguntas pendientes de validación (st == "pend").
- Agrupa duplicadas (campo "dg": número de la primera aparición).
- Etiqueta cada opción con los conceptos o servicios que propone (campo "t"),
  para detectar qué conceptos confundes.
- No cambia textos ni respuestas. Falla si una pregunta no pasa las validaciones.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "bank.json"
OUT = ROOT / "app" / "src" / "main" / "assets" / "questions.js"

# Peso de cada sección en la guía oficial del examen (porcentaje).
SECTION_WEIGHTS = {"1": 13, "2": 16, "3": 21, "4": 20, "5": 18, "6": 13}

# Conceptos: nombre visible -> expresión regular sobre el texto de la opción.
CONCEPTS = [
    ("BigQuery ML", r"BigQuery ML|BQML|CREATE MODEL|ML\.(?:PREDICT|EVALUATE|EXPLAIN|FORECAST|TRANSFORM|CONFUSION)|ARIMA"),
    ("BigQuery", r"\bBigQuery\b(?! ML)"),
    ("Dataflow / Beam", r"Dataflow|Apache Beam|\bBeam\b"),
    ("Pub/Sub", r"Pub/?Sub"),
    ("Spark / Dataproc", r"Dataproc|\bSpark\b|PySpark|Hadoop"),
    ("Cloud Storage", r"Cloud Storage|\bGCS\b|bucket"),
    ("Bigtable", r"Bigtable"),
    ("Spanner", r"Spanner"),
    ("Cloud SQL", r"Cloud SQL"),
    ("Firestore / Datastore", r"Firestore|Datastore"),
    ("Memorystore / caché", r"Memorystore|Redis|Memcached"),
    ("Cloud Run", r"Cloud Run(?! function)"),
    ("Cloud Run functions", r"Cloud Functions?|Cloud Run functions?"),
    ("GKE / Kubernetes", r"GKE|Kubernetes"),
    ("Compute Engine / VM", r"Compute Engine|\bVMs?\b|Deep Learning VM"),
    ("App Engine", r"App Engine"),
    ("Composer / Airflow", r"Composer|Airflow"),
    ("Cloud Scheduler", r"Cloud Scheduler"),
    ("Cloud Build / CI-CD", r"Cloud Build|CI/CD|GitHub Actions|Jenkins"),
    ("Pipelines / Kubeflow", r"Vertex AI Pipelines|Agent Platform Pipelines|\bKubeflow\b|\bKFP\b|pipeline (?:run|job|component)|Pipelines\b"),
    ("TFX", r"\bTFX\b|TensorFlow Extended|tf\.Transform|TensorFlow Transform|ExampleGen|Evaluator|ModelValidator"),
    ("ML Metadata / linaje", r"ML Metadata|Metadata|lineage|linaje"),
    ("Experiments", r"Vertex AI Experiments|Experiments\b|experiment tracking"),
    ("TensorBoard", r"TensorBoard"),
    ("AutoML", r"AutoML"),
    ("Entrenamiento custom", r"custom training|custom (?:model|container)|training job|CustomTrainingJob|custom job"),
    ("Tuning de hiperparámetros", r"hyperparameter|Vizier|tuning job"),
    ("Feature Store", r"Feature ?Store|featurestore"),
    ("Model Registry", r"Model Registry"),
    ("Predicción online / endpoints", r"endpoint|online prediction|real-time (?:prediction|inference)|online serving"),
    ("Predicción batch", r"batch prediction|BatchPredict"),
    ("Model Monitoring / drift", r"Model Monitoring|drift|skew"),
    ("Explicabilidad (Shapley, IG)", r"Explainable|explanation|Shapley|Integrated Gradients|XRAI|feature attribution|SHAP|LIME|What-If"),
    ("Workbench / notebooks", r"Workbench|notebook|Jupyter"),
    ("Colab Enterprise", r"Colab"),
    ("Vision API", r"Vision API|Cloud Vision"),
    ("Natural Language API", r"Natural Language API|Cloud Natural Language"),
    ("Speech-to-Text", r"Speech-to-Text|Speech API"),
    ("Translation API", r"Translation"),
    ("Document AI", r"Document AI"),
    ("Video Intelligence", r"Video Intelligence|Vertex AI Vision"),
    ("Gemini / LLM", r"Gemini|\bLLM|PaLM|large language model|prompt"),
    ("Model Garden", r"Model Garden"),
    ("RAG / Vector Search", r"\bRAG\b|Vector Search|vector database|Agent Builder|Vertex AI Search|Agent Search|Matching Engine"),
    ("Fine-tuning / transfer learning", r"fine-tun|transfer learning|pre-?trained model"),
    ("Dataprep / Data Fusion", r"Dataprep|Data Fusion"),
    ("Looker / Data Studio", r"Looker|Data Studio"),
    ("DLP / datos sensibles", r"\bDLP\b|Data Loss Prevention|Sensitive Data Protection|PII"),
    ("TPU", r"\bTPUs?\b"),
    ("GPU", r"\bGPUs?\b|NVIDIA|\bA100\b|\bV100\b|\bT4\b|\bP100\b|\bK80\b|\bL4\b"),
    ("Entrenamiento distribuido", r"Mirrored|MultiWorker|ParameterServer|TPUStrategy|distribut|Reduction Server|Horovod|data parallel|FSDP"),
    ("tf.data / TFRecord", r"tf\.data|TFRecord|interleave|prefetch"),
    ("Caching de pipelines", r"cach"),
    ("Canary / traffic split", r"canary|traffic split|A/B"),
    ("Desbalance de clases", r"oversampl|undersampl|SMOTE|class weight|downsampl|upweight|imbalanc"),
    ("Escalado / normalización", r"normaliz|standardiz|scal(?:e|ing) the|min-?max|z-score"),
    ("Codificación de features", r"one-hot|embedding|hash|bucketiz|feature cross|\bencod"),
    ("Regularización", r"\bL1\b|\bL2\b|regulariz|dropout|Lasso|Ridge"),
    ("Early stopping", r"early stopping"),
    ("Validación cruzada / splits", r"cross-validation|k-fold|holdout|validation (?:set|data)|test (?:set|data)|split (?:the|your)? ?data|data split|chronological"),
    ("Métricas: precisión/recall/F1", r"precision|recall|F1|F-beta"),
    ("Métricas: AUC/ROC/PR", r"\bAUC\b|\bROC\b|PR curve|precision-recall curve"),
    ("Métricas de regresión", r"RMSE|MAE|RMSLE|MAPE|R-squared|log loss"),
    ("Umbral de decisión", r"threshold"),
    ("Autoscaling / réplicas", r"autoscal|\breplicas?\b|min(?:imum)? (?:number of )?nodes|max(?:imum)? (?:number of )?nodes|machine type"),
    ("Cuotas / permisos IAM", r"quota|\bIAM\b|service account|permission|\broles?\b"),
    ("Heurística / reglas", r"heuristic|rule-based|simple rule"),
]
CONCEPT_RX = [(name, re.compile(rx, re.I)) for name, rx in CONCEPTS]


def tags_for(text):
    text = re.sub(r"⟦[^⟧]*⟧", " ", text)
    text = re.sub(r"^[A-F]\.\s*", "", text)
    return [name for name, rx in CONCEPT_RX if rx.search(text)]


def validate(q):
    errs = []
    opts = q.get("o") or []
    letters = [o[:1] for o in opts]
    if not q.get("q"): errs.append("sin enunciado")
    if len(opts) < 2: errs.append("menos de 2 opciones")
    if letters != list("ABCDEF"[: len(opts)]): errs.append(f"letras inválidas {letters}")
    a = q.get("a") or ""
    if not re.fullmatch(r"[A-F]+", a) or any(L not in letters for L in a): errs.append(f"respuesta inválida {a!r}")
    if not q.get("p"): errs.append("sin explicación")
    if not q.get("cat"): errs.append("sin categoría")
    return [f"#{q.get('n')}: {e}" for e in errs]


def main():
    d = json.loads(SRC.read_text(encoding="utf-8"))
    qs, errors = [], []
    for q in d["qs"]:
        if q["st"] == "pend":
            continue
        errors += validate(q)
        x = {"n": str(q["n"]), "q": q["q"], "o": q["o"], "a": q["a"], "p": q["p"], "ox": q["ox"], "c": q["cat"],
             "t": {o[0]: tags_for(o) for o in q["o"]}}
        for src, dst in (("g", "g"), ("d", "d"), ("nt", "nt"), ("rad", "r")):
            if q.get(src): x[dst] = q[src]
        if q.get("dup"): x["dg"] = str(q["dup"])
        if q["st"] == "ia": x["ia"] = 1
        if q["st"] == "chg": x["chg"] = 1
        qs.append(x)
    if errors:
        print("\n".join(errors)); sys.exit(1)
    untagged = sum(1 for x in qs for L, t in x["t"].items() if not t)
    out = {"qs": qs, "gl": d["gl"], "sub": d["sub"], "sec": d["sec"], "w": SECTION_WEIGHTS}
    OUT.write_text("window.QDATA=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";", encoding="utf-8")
    total_opts = sum(len(x["o"]) for x in qs)
    print(f"OK: {len(qs)} preguntas, {sum(1 for x in qs if 'dg' in x)} duplicadas agrupadas, "
          f"{total_opts - untagged}/{total_opts} opciones con al menos un concepto -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
