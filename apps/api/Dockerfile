# Build: the Maven wrapper downloads Maven itself; dependencies are cached in their own layer.
FROM eclipse-temurin:25-jdk-noble AS build
# The Maven wrapper needs curl and unzip to fetch and unpack Maven.
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src src
RUN ./mvnw -B -q -DskipTests package && cp target/*.jar /app.jar

# Run: Java runtime plus Tesseract and its Vietnamese model for server OCR.
FROM eclipse-temurin:25-jre-noble
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-vie libtesseract-dev \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home /data archive \
 && mkdir -p /data/archive-files && chown -R archive /data
COPY --from=build /app.jar /app/app.jar
USER archive
ENV CG_SERVER_ADDRESS=0.0.0.0 \
    PORT=8081 \
    CG_STORAGE_ROOT=/data/archive-files \
    CG_TESSDATA=/usr/share/tesseract-ocr/5/tessdata \
    SERVER_FORWARD_HEADERS_STRATEGY=native \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -Duser.timezone=UTC"
VOLUME /data/archive-files
EXPOSE 8081
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8081 && printf 'GET /api/v1/session HTTP/1.0\\r\\n\\r\\n' >&3 && head -1 <&3 | grep -q ' 200 '"]
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
