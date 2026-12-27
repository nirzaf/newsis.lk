FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir --no-deps -r requirements.txt
COPY relay.py .
USER 65532:65532
CMD ["python","-IBu","relay.py"]
