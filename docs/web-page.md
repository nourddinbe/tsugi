# The web page

A page to see how Tsugi is doing. It only reads. It cannot change anything.

It is off until `TSUGI_WEB_PORT` is set, and only `tsugi start` opens it.

## What it shows

- The queue of each repository, in order, with the priority, the age and what is happening to the first one
- The pull requests that failed, at the end of the queue
- The last pass of each repository, with how long it took and the error if there was one, and how long GitHub asked to wait
- How long it has been running and the poll time
- A warning when it is a dry run or when the page lost the connection
- The last 500 lines of the logs, live, with a filter by level and by text

The data stays in memory. When Tsugi restarts the page starts empty and fills with the next pass. Nothing is lost, because the state of the queue is in GitHub.

## Settings

| Variable             | What it does                                         |
| -------------------- | ---------------------------------------------------- |
| `TSUGI_WEB_PORT`     | The port. Without it the page is off                 |
| `TSUGI_WEB_PASSWORD` | If set, the browser asks for it. Any user name works |

## With Docker

Publish the port in `compose.yaml`.

```yaml
services:
  tsugi:
    ports:
      - '8080:8080'
```

Set a password when the port is reachable by other people. Without one, anybody who can reach the port sees the names of the repositories and the titles of the pull requests.

The page uses a basic password and no encryption. Do not put it on the internet as it is. Put it behind a reverse proxy with HTTPS.

## Addresses

| Address       | What it gives                                         |
| ------------- | ----------------------------------------------------- |
| `/`           | The page                                              |
| `/api/status` | The state and the logs as JSON                        |
| `/api/events` | A stream of changes, for the page                     |
| `/health`     | `ok`, always without a password, to check it is alive |

Every other method than `GET` answers 405.

## What it does not show

The token and the rest of the settings are never sent. The page writes what GitHub gives it as text, never as HTML.
