# Kalshit · Live BTC/USD monitor

**Version 1 (v1.0.0)** · [Installation](#installation) · [Chart preview](docs/kalshi-chart.md) · [Market structure](#market-structure) · [All commands](#command-examples)

Watch individual Bitcoin trades, compare Coinbase prices with the current Kalshi 15-minute target, and follow one-minute market structure breaks in your terminal. The monitor is read-only. The standard modes require no market-data credentials.

## Installation

### 1. Check Node.js

Install [Node.js](https://nodejs.org/en/download) **22.15 or newer**. Open Terminal on macOS or Linux, or PowerShell in Windows Terminal, and check the installed version.

```sh
node --version
```

Use a Unicode terminal at least 60 columns wide and 18 rows tall for charts. The examples use `node btc` on all three platforms. The live dashboard has been tested on macOS.

### 2. Get the project

Sign in with a GitHub account that has access to this repository. [Download the Version 1 ZIP](https://github.com/sushiramenboi/kalshit/archive/refs/tags/v1.0.0.zip), extract it and open a terminal in the folder containing `btc` and `package.json`.

If you prefer Git, [clone the repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/cloning-a-repository) and enter its folder.

```sh
git clone https://github.com/sushiramenboi/kalshit.git
cd kalshit
```

### 3. Verify and run

The CLI uses only Node.js built-ins. You can skip `npm install`. Run these checks offline.

```sh
node btc --version
node --test
```

Version 1 prints `btc v1.0.0`. To start the live feed, connect to the internet and choose a command.

| Command | Dashboard |
| --- | --- |
| `node btc` | Coinbase tick chart with one dollar per row |
| `node btc --kalshi` | Live price, target, price difference and countdown |
| `node btc --kalshi --structure` | Kalshi chart with swing levels, break alerts and order blocks |

Press **Ctrl+C** to stop. On macOS and Linux, you can also use `./btc` from a Git checkout.

<details>
<summary>Troubleshooting</summary>

- **Command not found** — Reopen the terminal after installing Node.js and check `node --version`.
- **Cannot find module** — Run the command in the extracted or cloned project folder. Keep `btc`, `package.json` and `src/` together.
- **No chart or missing symbols** — Enlarge the window and use a font with Braille characters. Run `node btc --stream -n 5` to check the feed in plain text.
- **Repository not found** — Check that the same GitHub account can open the repository in a browser. The ZIP link also requires repository access.

</details>

## Kalshi BTC 15-minute chart

```sh
node btc --kalshi
node btc --kalshi --range 15m
```

Use a terminal at least 60 columns by 18 rows. The chart looks up the active `KXBTC15M` contract using [Kalshi's public markets API](https://docs.kalshi.com/getting_started/quick_start_market_data). **To beat** is the contract target. **Now · Coinbase** is the latest Coinbase BTC/USD trade. The difference and percentage compare those two values. At expiry the CLI removes the old target and checks for the next one. If the next strike is pending or the request fails, it retries every five seconds.

| Key | Time shown |
| --- | --- |
| **1** | LIVE, the latest 30 seconds |
| **2** | 5 minutes |
| **3** | 15 minutes |
| **4** | 1 hour |

The time scale runs left to right in UTC. The dollar scale adjusts to the displayed prices. A dashed line marks the target, or an arrow shows its direction outside the LIVE view. The dot marks the most recent point. Recent [Coinbase trades](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades) and older [one-minute closes](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles) provide startup history when available. The line joins sampled prices. Switch ranges without restarting the feed. Press **Q** or **Ctrl+C** to quit.

**Price sources matter.** Kalshi uses CF Benchmarks' Bitcoin Real-Time Index (BRTI). The [15-minute market rules](https://help.kalshi.com/en/articles/13823838-crypto-markets) compare one-minute averages at the opening and closing boundaries. Coinbase can differ from that index. A single current price or crossing of the target does not establish the settlement result.

### Market structure

```sh
node btc --kalshi --structure
node btc --kalshi --structure --range live
```

This mode opens a 15-minute chart. Keys **1–4** change the visible range while the indicator keeps using **one-minute Coinbase candles**. Press **O** to cycle through active order blocks and **Q** to quit. No additional credentials are required. The mode uses trade volume, so it cannot be combined with `--brti`.

| Row | How to read it |
| --- | --- |
| **1m MSB** | The last confirmed market structure break, its broken price level and the UTC close time. The matching horizontal line connects the swing to the break when visible. |
| **LIVE** | A provisional break can disappear before close. **Reverted** means the condition stopped holding during this minute, even between screen refreshes. The countdown is for this candle. **Time left** above the graph tracks the Kalshi contract. |
| **SWINGS** | The latest confirmed high and low. A × marks a level already broken. Each pivot requires seven candles on either side, so the earliest confirmation comes seven minutes after the pivot candle closes. |
| **OB** | The selected order block’s direction, price band and strength score. Shading shows the part of that band inside the chart. The score is a momentum and volume measure. An 80/100 score does **not** imply an 80% chance of winning. |

The indicator checks each trade against the last confirmed swing. A bullish break needs a crossing above the high and a momentum z-score above +0.5. A bearish break needs a crossing below the low and a score below −0.5. Momentum measures the current change against 50 one-minute price changes. The first trade of the next minute confirms the previous close. Crossing a level during the minute alone cannot confirm a break.

For each confirmed break, the indicator searches the preceding ten candles for the latest opposite-colored candle and uses its low and high as the zone. It falls back to the break candle if none qualifies. The score adds 20 times the absolute momentum z-score to half the volume percentile against the prior 100 minutes, capped at 100. Missing volume history displays **—**. A low below a bullish zone or a high above a bearish zone retires that block. The dashboard tracks the ten most recent breaks.

At startup, the indicator loads completed [Coinbase candles](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles). It builds new candles from the unsampled trades, independently of the graph. It recovers the partial startup minute and interrupted minutes from Coinbase after close. During recovery, confirmation can take longer. Only consecutive candles count toward warmup. The [TradingView CRYPTO index](https://www.tradingview.com/support/solutions/43000717122-where-do-i-find-the-average-prices-of-cryptocurrencies-and-their-trading-volumes/) uses averaged prices, so break times, levels and scores can differ.

**Credit and license.** The one-minute indicator in [src/structure.js](src/structure.js) adapts [Market Structure Break & OB Probability Toolkit](https://www.luxalgo.com/library/indicator/market-structure-break-ob-probability-toolkit/) © LuxAlgo, licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). This JavaScript adaptation uses Coinbase candles, separates previews from confirmations and supplies terminal chart annotations. The adaptation is distributed under the same license.

### Optional BRTI source

Only this mode needs a Kalshi [market-data key](https://docs.kalshi.com/getting_started/api_keys) and access to the [CF Benchmarks 5 Hz WebSocket](https://docs.kalshi.com/websockets/cfbenchmarks-value-5hz). Keep the private key file outside the project. Set two environment variables locally using your shell or secret manager.

| Variable | Local value |
| --- | --- |
| `KALSHI_API_KEY_ID` | Your Kalshi API key ID |
| `KALSHI_PRIVATE_KEY_PATH` | Absolute path to the private key file |

The CLI reads the process environment directly. It does not load a `.env` file automatically. Keep credentials, keys and terminal captures out of commits and issue reports.

```sh
node btc --kalshi --brti
```

This mode uses the published BRTI ticks, up to five per second. History builds from launch. The client signs the handshake locally and subscribes only to BRTI. Missing index values stay empty. Tests cover signing and message handling with temporary test keys. A live authenticated BRTI connection has not been verified.

## Reading the tick chart

Each row represents **$1**. The chart rounds prices to the nearest dollar and follows the latest trades. The dot on the right marks the latest trade. Arrows (↑ or ↓) mark older prices above or below the visible range. The compact chart also moves one step per dollar. The live price, trade table, and stream output keep cent precision.

Each column represents one executed trade, including trades at the same price. The UTC timestamps show the time span covered by the chart. During a burst, the chart can cover just a few seconds.

An 80-column terminal shows 61 trades. Widen the window to see up to 160. The table below the chart lists recent price changes, newest first. A missing trade ID or a new snapshot starts a fresh chart segment so the line never crosses a known gap.

The full chart needs a terminal at least 60 columns wide and 18 rows tall. Dashboards with 13–17 rows use a one-line sparkline. Use `node btc --compact` to request that view in a larger window. Below 60 columns or 13 rows, the basic monitor starts in line mode.

## Command examples

| Command | Output |
| --- | --- |
| `node btc --compact` | Dashboard with a single-row chart |
| `node btc --changes-only` | One line for each price move, including one-cent moves |
| `node btc --stream` | Every received trade, including repeats at the same price |
| `node btc -c -n 10` | The next ten price changes, then exit |
| `node btc --json -n 100 > trades.jsonl` | The next 100 trades, one JSON object per line |
| `node btc --version` | Installed version |
| `node btc --help` | All flags |

Pipes, small terminals, and terminals without cursor controls use line output automatically. Diagnostics go to standard error. Run `node --test` to check the CLI offline.

## Timing and coverage

The monitor subscribes to Coinbase’s public [matches and heartbeat channels](https://docs.cdp.coinbase.com/exchange/websocket-feed/channels#matches-channel) over a persistent [WebSocket](https://docs.cdp.coinbase.com/exchange/websocket-feed/overview). It processes messages on arrival with no polling interval. It tracks executed BTC/USD trades on this exchange. Bids, asks, and prices on other exchanges can differ.

The dashboard runs the WebSocket in a separate worker and timestamps each trade on receipt. The chart updates immediately after quiet periods. During bursts it schedules a redraw about every 17 ms, retaining intermediate ticks in the rolling window. The stream and JSON modes bypass the chart and its refresh schedule.

The estimated delay is the local receipt time minus the exchange timestamp in milliseconds. Exchange processing, network conditions, and clock differences affect that estimate. It excludes time spent waiting for a redraw and drawing the terminal. Keep your computer’s clock synchronized. A negative reading appears as `clock skew` in text output.

The startup snapshot provides a baseline. Only new trades count toward `--count` and appear in line output. JSON retains Coinbase’s original `time` and `trade_id` alongside `received_at`, `delay_ms`, `price`, `change_usd`, and `gap`. Prices and changes are in USD.

Coinbase can drop matches. The CLI flags gaps in trade IDs and skips duplicates or out-of-order IDs. A gap makes the immediate price change unknown (`null` in JSON). If the connection closes, stalls for eight seconds, or falls behind the heartbeat, the CLI reconnects with increasing waits of up to 30 seconds. A fresh snapshot restores the current price. Missed trades are not replayed.
