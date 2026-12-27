# One container with the web app (nginx) and the API, for Render: free services there cannot call each other privately.
# Build from the repository root: docker build -f deploy/render/Dockerfile .
FROM node:24-alpine AS web
WORKDIR /src
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
RUN npm run build

FROM eclipse-temurin:25-jdk-noble AS api
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /src
# Maven Central turns away Render's shared build machines (HTTP 429), so use Google's mirror of it.
ENV MVNW_REPOURL=https://maven-central.storage-download.googleapis.com/maven2
COPY deploy/render/maven-settings.xml /root/.m2/settings.xml
COPY apps/api/.mvn .mvn
COPY apps/api/mvnw apps/api/pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY apps/api/src src
RUN ./mvnw -B -q -DskipTests package && java -Djarmode=tools -jar target/*.jar extract --destination /app && mv /app/*.jar /app/app.jar

FROM eclipse-temurin:25-jre-noble AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends nginx-light tesseract-ocr tesseract-ocr-vie libtesseract-dev \
 && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default \
 && useradd --system --uid 10001 --home /data archive \
 && mkdir -p /data/archive-files && chown -R archive /data
COPY --from=api /app /app

# Start once against a throwaway database and keep what the JVM loaded (AOT cache): the small CPU share of Render's
# free plan then needs less time to start after the service has slept. It must be the very same Java as at run time.
FROM runtime AS train
RUN apt-get update && apt-get install -y --no-install-recommends postgresql
COPY deploy/render/train.sh /train.sh
RUN bash /train.sh

FROM runtime
COPY --from=train /app/app.aot /app/app.aot
COPY --from=web /src/dist /usr/share/nginx/html
COPY deploy/render/starting.html /usr/share/nginx/starting.html
COPY deploy/render/nginx.conf /etc/nginx/nginx.conf
COPY deploy/render/start.sh /start.sh
USER archive
ENV CG_STORAGE_ROOT=/data/archive-files \
    CG_TESSDATA=/usr/share/tesseract-ocr/5/tessdata \
    SERVER_FORWARD_HEADERS_STRATEGY=native \
    MALLOC_ARENA_MAX=2 \
    OMP_THREAD_LIMIT=1
CMD ["bash", "/start.sh"]
