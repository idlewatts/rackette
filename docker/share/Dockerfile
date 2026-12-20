# Rackette short links (optional): without it, Share falls back to long #r= links.
FROM python:3.13-alpine
COPY share.py /app/share.py
USER 10001
VOLUME /data
EXPOSE 8081
CMD ["python", "-u", "/app/share.py"]
