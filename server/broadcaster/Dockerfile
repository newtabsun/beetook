FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /broadcaster .

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/* && useradd -u 1000 bee && mkdir /data && chown bee /data
COPY --from=build /broadcaster /usr/local/bin/broadcaster
USER bee
VOLUME /data
EXPOSE 8080
CMD ["broadcaster"]
