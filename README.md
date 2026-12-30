# Kalshit

Watch live BTC/USD trades from Coinbase in your terminal. Add `--kalshi` to see the target for the current 15-minute market and how much time is left. [Preview the chart](docs/kalshi-chart.md).

## Run it

You'll need [Node.js](https://nodejs.org/en/download) 22.15 or newer. Kalshit only uses Node's built-in modules, so you can skip `npm install`.

```sh
git clone https://github.com/sushiramenboi/kalshit.git
cd kalshit
node btc
```

If you [download the ZIP](https://github.com/sushiramenboi/kalshit/archive/refs/tags/v1.0.0.zip), extract it and run `node btc` in the folder containing `package.json`.

Each column is one trade, even when the price stays the same. The chart starts over if it misses a trade. Press `Ctrl+C` to quit.

## Kalshi chart

Open a terminal at least 60 columns wide and 18 rows tall. This view is read-only and works without an API key.

```sh
node btc --kalshi
```

Press `1` for the last 30 seconds, `2` for 5 minutes, `3` for 15 minutes or `4` for an hour. To open the 15-minute view directly, run `node btc --kalshi --range 15m`.

Coinbase prices can differ from Kalshi's settlement price. [Kalshi compares one-minute averages](https://help.kalshi.com/en/articles/13823838-crypto-markets) of the Bitcoin Real-Time Index (BRTI) at the start and end of the market.

### Market structure

`node btc --kalshi --structure` marks swing highs, swing lows and order blocks. The indicator uses one-minute Coinbase candles even when you change the chart range. A `LIVE` break can disappear before the candle closes.

Press `O` to cycle through active order blocks. Their scores measure momentum and volume, so don't read them as odds.

### Optional BRTI source

If you have [CF Benchmarks feed access](https://docs.kalshi.com/websockets/cfbenchmarks-value-5hz), set `KALSHI_API_KEY_ID` and `KALSHI_PRIVATE_KEY_PATH` in your shell. Use the full path to your [private key](https://docs.kalshi.com/getting_started/api_keys) and keep the file outside the repo.

Run `node btc --kalshi --brti` to chart the index. You can't combine it with `--structure` because the indicator needs Coinbase trade volume. This mode has only been tested with a simulated feed.

## Command examples

```sh
node btc --compact                  # Show a one-line chart
node btc --stream -n 5              # Print the next five trades
node btc --changes-only             # Print only price changes
node btc --json -n 100 > trades.jsonl
node btc --version
node btc --help
node --test                         # Run the tests offline
```

## Credit

The [indicator](src/structure.js) is based on [Market Structure Break & OB Probability Toolkit](https://www.luxalgo.com/library/indicator/market-structure-break-ob-probability-toolkit/) © LuxAlgo. The JavaScript version uses Coinbase candles, separates live and confirmed breaks, and draws them in the terminal. The adaptation uses the same [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) license.
