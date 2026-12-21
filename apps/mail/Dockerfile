FROM python:3.12-slim
RUN pip install --no-cache-dir aiosmtpd==1.4.6 'aiohttp>=3.13.3,<4'
WORKDIR /mail
COPY relay.py .
USER 65534
CMD ["python","-B","relay.py"]
