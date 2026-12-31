#!/usr/bin/env python3
"""Build Jekyll blogroll data and combined RSS feed from blogroll.opml via dyne/rss-aggregator."""

import argparse
import configparser
import datetime as dt
import html
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse
import xml.etree.ElementTree as ET


SITE_TITLE = "Storage and Stuff — Blogroll"
SITE_LINK = "https://evancs.com/blogroll/"
OWNER_NAME = "Evan Smith"
MAX_TAGS = 4


class _TextExtractor(HTMLParser):
    """Strip HTML markup and collapse text nodes."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self._parts = []
        self._skip_depth = 0

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in ("script", "style"):
            self._skip_depth += 1
        elif t in ("br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"):
            self._parts.append(" ")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in ("script", "style") and self._skip_depth > 0:
            self._skip_depth -= 1
        elif t in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"):
            self._parts.append(" ")

    def handle_data(self, data):
        if self._skip_depth == 0 and data:
            self._parts.append(data)

    def get_text(self):
        return " ".join("".join(self._parts).split())


def clean_text(value):
    """Convert raw HTML or entity-encoded strings into compact plain text."""
    if not value or not isinstance(value, str):
        return ""
    unescaped = html.unescape(value)
    parser = _TextExtractor()
    parser.feed(unescaped)
    parser.close()
    text = parser.get_text()
    # Handle occasional double-encoded entities/tags from upstream feeds.
    if "&" in text or ("<" in text and ">" in text):
        second = _TextExtractor()
        second.feed(html.unescape(text))
        second.close()
        text = second.get_text()
    return text.strip()


def truncate_blurb(text, max_chars):
    """Truncate text cleanly at a word boundary around max_chars."""
    if not text or max_chars <= 0:
        return ""
    if len(text) <= max_chars:
        return text
    clipped = text[:max_chars].rsplit(" ", 1)[0].rstrip(" ,.;:-—–")
    if not clipped:
        clipped = text[:max_chars].rstrip()
    return clipped + "…"


def normalize_host(url):
    """Extract lowercase hostname without leading 'www.'."""
    if not url:
        return ""
    try:
        host = (urlparse(url).hostname or "").lower()
    except ValueError:
        return ""
    if host.startswith("www."):
        host = host[4:]
    return host


def is_http_url(url):
    """Return True if url is an absolute http:// or https:// URL."""
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def slugify(text, fallback="feed"):
    """Create a URL-safe slug from text."""
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return slug or fallback


def parse_opml(opml_path):
    """Parse OPML 2.0 outlines with xmlUrl into a list of feed dicts."""
    tree = ET.parse(opml_path)
    root = tree.getroot()
    body = root.find("body")
    if body is None:
        return []

    feeds = []
    used_slugs = set()

    def walk(node, category=""):
        for outline in node.findall("outline"):
            xml_url = (outline.attrib.get("xmlUrl") or "").strip()
            label = (outline.attrib.get("title") or outline.attrib.get("text") or "").strip()
            if xml_url and is_http_url(xml_url):
                html_url = (outline.attrib.get("htmlUrl") or "").strip()
                if not is_http_url(html_url):
                    parsed = urlparse(xml_url)
                    html_url = f"{parsed.scheme}://{parsed.netloc}/"
                description = clean_text(outline.attrib.get("description") or "")
                title = label or normalize_host(html_url) or normalize_host(xml_url)
                base_slug = slugify(title)
                slug = base_slug
                suffix = 2
                while slug in used_slugs:
                    slug = f"{base_slug}-{suffix}"
                    suffix += 1
                used_slugs.add(slug)

                feed_entry = {
                    "title": title,
                    "slug": slug,
                    "xml_url": xml_url,
                    "html_url": html_url,
                    "description": description,
                }
                if category:
                    feed_entry["category"] = category
                feeds.append(feed_entry)
            else:
                next_category = label or category
                walk(outline, next_category)

    walk(body)
    return feeds


def parse_datetime(raw):
    """Parse ISO-8601 or RFC-2822 timestamps into UTC datetime, or None."""
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s:
        return None

    iso_candidate = s
    if iso_candidate.endswith("Z"):
        iso_candidate = iso_candidate[:-1] + "+00:00"
    # Python 3.9 fromisoformat only accepts 3 or 6 fractional digits.
    match = re.match(r"^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})\.(\d+)(.*)$", iso_candidate)
    if match:
        head, frac, tail = match.groups()
        frac = (frac + "000000")[:6]
        iso_candidate = f"{head}.{frac}{tail}"
    try:
        parsed = dt.datetime.fromisoformat(iso_candidate)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except ValueError:
        pass

    try:
        parsed = parsedate_to_datetime(s)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except (TypeError, ValueError):
        return None


def format_display_date(value):
    """Format a datetime as 'Mon DD, YYYY' (e.g. 'Dec 28, 2026')."""
    return f"{value.strftime('%b')} {value.day}, {value.year}"


def write_planet_config(config_path, feeds, output_dir, cache_dir):
    """Generate an INI config file for dyne/rss-aggregator."""
    cp = configparser.ConfigParser(interpolation=None)
    cp.optionxform = str  # preserve case
    cp["Planet"] = {
        "name": SITE_TITLE,
        "link": SITE_LINK,
        "owner_name": OWNER_NAME,
        "output_dir": str(output_dir),
        "cache_directory": str(cache_dir),
        "render_html": "true",
        "excerpt": "true",
        "items_per_page": "60",
        "new_feed_items": "10",
        "feed_timeout": "20",
        "spider_threads": "4",
        "log_level": "INFO",
    }
    for feed in feeds:
        cp[feed["xml_url"]] = {"name": feed["title"]}

    with open(config_path, "w", encoding="utf-8") as handle:
        cp.write(handle)


def match_feed(entry, feeds, by_title, by_host):
    """Match an aggregated entry to its OPML feed metadata."""
    source = entry.get("source") or {}
    source_title = clean_text(source.get("title") or "")
    source_url = (source.get("url") or "").strip()
    item_url = (entry.get("url") or "").strip()

    if source_title:
        hit = by_title.get(source_title.lower())
        if hit:
            return hit

    for candidate in (source_url, item_url):
        host = normalize_host(candidate)
        if host and host in by_host:
            return by_host[host]

    # Fallback if dyne emitted an entry whose metadata didn't match OPML directly.
    fallback_title = source_title or normalize_host(source_url) or normalize_host(item_url) or "External Feed"
    fallback_url = source_url if is_http_url(source_url) else (
        f"{urlparse(item_url).scheme}://{urlparse(item_url).netloc}/" if is_http_url(item_url) else ""
    )
    return {
        "title": fallback_title,
        "slug": slugify(fallback_title),
        "html_url": fallback_url,
    }


def atomic_write_text(path, content):
    """Atomically write UTF-8 text to path, creating parent directories if needed."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_name(f".{path.name}.tmp")
    with open(tmp_path, "w", encoding="utf-8") as handle:
        handle.write(content)
    os.replace(tmp_path, path)


def load_aggregator_entries(output_dir):
    """Read dyne/rss-aggregator news-index.json and numbered news/*.json payloads."""
    index_path = Path(output_dir) / "news-index.json"
    if not index_path.is_file():
        return []
    with open(index_path, "r", encoding="utf-8") as handle:
        index_data = json.load(handle)

    entries = []
    for rel_url in index_data.get("urls") or []:
        entry_path = Path(output_dir) / rel_url
        if not entry_path.is_file():
            continue
        try:
            with open(entry_path, "r", encoding="utf-8") as handle:
                entries.append(json.load(handle))
        except (OSError, ValueError) as exc:
            print(f"Warning: failed to read {entry_path}: {exc}", file=sys.stderr)
    return entries


def build_items(raw_entries, feeds, max_items, max_per_feed, blurb_chars):
    """Normalize, deduplicate, sort, and cap aggregated entries."""
    by_title = {f["title"].lower(): f for f in feeds}
    by_host = {}
    for f in feeds:
        for url in (f["html_url"], f["xml_url"]):
            host = normalize_host(url)
            if host and host not in by_host:
                by_host[host] = f

    seen_urls = set()
    parsed_items = []

    for entry in raw_entries:
        url = (entry.get("url") or "").strip()
        if not is_http_url(url):
            continue
        if url in seen_urls:
            continue

        title = clean_text(entry.get("title") or "")
        if not title:
            continue

        seen_urls.add(url)
        matched = match_feed(entry, feeds, by_title, by_host)

        raw_blurb = entry.get("summary") or entry.get("content") or ""
        blurb = truncate_blurb(clean_text(raw_blurb), blurb_chars)

        parsed_dt = parse_datetime(entry.get("date") or "")
        date_iso = parsed_dt.date().isoformat() if parsed_dt else ""
        date_display = format_display_date(parsed_dt) if parsed_dt else ""
        sort_key = parsed_dt.timestamp() if parsed_dt else float("-inf")

        author_obj = entry.get("author") or {}
        author_name = clean_text(author_obj.get("name") or "") if isinstance(author_obj, dict) else ""
        if author_name and author_name.lower() == matched["title"].lower():
            author_name = ""

        tags = []
        seen_tags = set()
        for raw_tag in entry.get("tags") or []:
            tag = clean_text(raw_tag)
            if not tag:
                continue
            key = tag.lower()
            if key in seen_tags:
                continue
            seen_tags.add(key)
            tags.append(tag)
            if len(tags) >= MAX_TAGS:
                break

        item = {
            "title": title,
            "url": url,
            "domain": normalize_host(url),
            "source_title": matched["title"],
            "source_url": matched["html_url"],
            "source_slug": matched["slug"],
            "date": date_iso,
            "date_display": date_display,
            "blurb": blurb,
            "tags": tags,
        }
        if author_name:
            item["author"] = author_name

        parsed_items.append((sort_key, item))

    parsed_items.sort(key=lambda pair: pair[0], reverse=True)

    per_feed_counts = {}
    final_items = []
    for _, item in parsed_items:
        slug = item["source_slug"]
        count = per_feed_counts.get(slug, 0)
        if max_per_feed > 0 and count >= max_per_feed:
            continue
        per_feed_counts[slug] = count + 1
        final_items.append(item)
        if max_items > 0 and len(final_items) >= max_items:
            break

    return final_items, per_feed_counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--opml", default="blogroll.opml", help="Path to OPML blogroll file")
    parser.add_argument("--data-out", default="_data/blogroll.json", help="Output Jekyll data JSON path")
    parser.add_argument("--rss-out", default="blogroll-feed.xml", help="Output combined RSS XML path")
    parser.add_argument("--max-items", type=int, default=40, help="Maximum total items to keep")
    parser.add_argument("--max-per-feed", type=int, default=8, help="Maximum items per feed")
    parser.add_argument("--blurb-chars", type=int, default=240, help="Maximum characters per blurb")
    parser.add_argument(
        "--keep-existing-on-empty",
        action="store_true",
        help="Keep existing output files if zero items are fetched",
    )
    args = parser.parse_args()

    opml_path = Path(args.opml)
    if not opml_path.is_file():
        print(f"Error: OPML file not found: {opml_path}", file=sys.stderr)
        return 1

    feeds = parse_opml(opml_path)
    if not feeds:
        print(f"Error: no valid RSS feeds found in {opml_path}", file=sys.stderr)
        return 1

    print(f"Parsed {len(feeds)} feeds from {opml_path}.")

    with tempfile.TemporaryDirectory(prefix="blogroll-planet-") as tmpdir:
        tmp_path = Path(tmpdir)
        config_path = tmp_path / "config.ini"
        output_dir = tmp_path / "output"
        cache_dir = tmp_path / "cache"
        output_dir.mkdir(parents=True, exist_ok=True)
        cache_dir.mkdir(parents=True, exist_ok=True)

        write_planet_config(config_path, feeds, output_dir, cache_dir)

        cmd = [
            sys.executable,
            "-c",
            "import planet, sys; sys.exit(planet.main(sys.argv[1:]))",
            str(config_path),
        ]
        subprocess.run(cmd, check=True)

        raw_entries = load_aggregator_entries(output_dir)
        items, per_feed_counts = build_items(
            raw_entries,
            feeds,
            max_items=args.max_items,
            max_per_feed=args.max_per_feed,
            blurb_chars=args.blurb_chars,
        )

        if not items and args.keep_existing_on_empty and Path(args.data_out).is_file():
            print(
                "Warning: fetched 0 items; keeping existing "
                f"{args.data_out} and {args.rss_out}.",
                file=sys.stderr,
            )
            return 0

        now_utc = dt.datetime.now(dt.timezone.utc)
        payload = {
            "updated_at": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "updated_display": format_display_date(now_utc),
            "feeds": feeds,
            "items": items,
        }
        atomic_write_text(
            args.data_out,
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
        )

        news_xml_path = output_dir / "news.xml"
        if news_xml_path.is_file():
            atomic_write_text(args.rss_out, news_xml_path.read_text(encoding="utf-8"))
        else:
            print("Warning: dyne/rss-aggregator did not produce news.xml.", file=sys.stderr)

    print(f"Wrote {len(items)} items (from {len(raw_entries)} raw entries) to {args.data_out}.")
    for feed in feeds:
        print(f"  - {feed['title']}: {per_feed_counts.get(feed['slug'], 0)} kept")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
