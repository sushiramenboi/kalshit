# Kalshi chart preview

These historical examples show Coinbase trades against a Kalshi BTC target in an 80 × 24 terminal. Times are UTC. The examples omit terminal colors.

Run `node btc --kalshi` and press **1** for the latest 30 seconds or **3** for the past 15 minutes.

## LIVE

```text
  BTC 15 MIN   Kalshi   LIVE                               Closes 23:30:00 UTC

  TO BEAT          NOW · Coinbase        TIME LEFT
  $49,180.96       $49,076.12            13:23
  -$104.84 (-0.213%) vs target

                                                                      ↑ TARGET
                                                                    $49,105.00
  ⣆⣀⣀⣀⡠⠔⠤⢤                                                          $49,100.00
          ⠉⠲⠤⠒⠒⠒⠒⠒⢄                                                 $49,095.00
                  ⠈⠒⠦⢄                                              $49,090.00
                     ⢸⢄                                ⡀            $49,085.00
                      ⠸⢤                           ⢀⠤⠒⠉⠘⡄ ⢀⢠⠒⡇      $49,080.00
  · · · · · · · · · · ·⠘⡄ · · · · · · · ·⡤⢆⣀· ·⢀⡠⠔⠊⠁· · ⠈⣆⠼⠁·⣇⣀⡠●   $49,075.00
                        ⠱⣠⠤⢤⡠⠋⠉⠉⠉⠢⠤⠤⠤⠤⠤⣀⣀⠇⠈⠟⠢⡀⣰⠁                    $49,070.00
                                             ⠉                      $49,065.00
                                                                    $49,060.00
                                                                    $49,055.00
  23:16:07                   23:16:22                    23:16:37          UTC

  Coinbase   23:16:37 UTC   48 ms delay
  Coinbase spot   ·   Kalshi settles on the BRTI average
  1 LIVE   2 5M   3 15M   4 1H    ·    Ctrl+C quit
```

## 15M

```text
  BTC 15 MIN   Kalshi   15M                                Closes 23:30:00 UTC

  TO BEAT          NOW · Coinbase        TIME LEFT
  $49,180.96       $49,074.13            13:24
  -$106.83 (-0.217%) vs target

                                                                    $49,900.00
                                                                    $49,800.00
                                                                    $49,700.00
   ⠠⠤⠤⠤⠤⠤⠤⣀⣀⣀                                                       $49,600.00
             ⠉⠒⠢⠤⣀                                                  $49,500.00
                  ⠉⠒⠤⠤⢄⣀⣀⣀⣀⣀⣀                                       $49,400.00
                             ⠑⠢⡀                                    $49,300.00
  ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄⠈⠑⠤⠔⠒⠊⠉⠒⠒⠤⠤⣀┄┄┄┄┄┄┄┄┄⣀⣀┄┄┄┄┄┄┄┄┄┄┄       TARGET
  · · · · · · · · · · · · · · · · · · · · ·⠉⠒⠤⠤⠒⠒⠉⠉⠉· · · · ·⠈⠶⣄●   $49,100.00
                                                                    $49,000.00
                                                                    $48,900.00
                                                                    $48,800.00
  23:01:36                   23:09:06                    23:16:36          UTC

  Coinbase   23:16:36 UTC   57 ms delay
  Coinbase spot   ·   Kalshi settles on the BRTI average
  1 LIVE   2 5M   3 15M   4 1H    ·    Ctrl+C quit
```

## Reading the chart

In the first view, the target is above the visible price range. In the second, a dashed line marks the target. The dot shows the latest trade. The CLI draws the graph locally from price data.

Use [market structure mode](../README.md#market-structure) to add break markers and order blocks. See [the optional BRTI setup](../README.md#optional-brti-source) for the authenticated index feed.
