# Gallery

[Run the demo](https://hummusonrails.github.io/first-blood/) · [Set up Sepolia](Getting-started.md) · [How timing works](Architecture.md)

## Read the peaks

Blood matches the same event on Fast Feed (red) and standard RPC (neutral). In sample #008 the preset arrival times put Fast Feed 179.4 ms ahead. Drag the timeline until the first peak appears and the second one is still ahead.

[![The desktop monitor on sample pulse 008](Images/monitor.png)](Images/monitor.png)

## Connect a wallet

[Run live](https://hummusonrails.github.io/first-blood/#live) checks your Arbitrum Sepolia balances and ticket price after you choose **Connect wallet**. The [local collector](Getting-started.md#start-the-collector) times both feeds. On the live chart, the first matching arrival is zero.

[![Wallet setup with the collector download and pairing form](Images/wallet.png)](Images/wallet.png)

## Check the other outcome

[Play #005](https://hummusonrails.github.io/first-blood/#sample=5). The negative gap means standard RPC came in first. The summary uses all completed pairs in the current source.

[![Replay with a standard RPC win above the pulse history](Images/history.png)](Images/history.png)

## Time the parser

Open **How fast is Blood?** to compare Blood and TypeScript on the same synthetic messages. Try a stream full of matches, then add 510 unrelated transactions. The numbers below show processing time per frame measured in a local browser. Run the benchmark for results on your own machine.

[![Expanded engineering notes and three parser timings](Images/benchmark.png)](Images/benchmark.png)

## Replay on a phone

Both lanes keep the same millisecond axis. The theme switch lives beside the GitHub link.

<p align="center">
  <a href="Images/phone.png"><img src="Images/phone.png" width="350" alt="Sample pulse in light mode on a phone"></a>
</p>

These browser screenshots show sample mode and wallet setup before connection. See the [artwork notes](Artwork.md) and [screenshot instructions](Testing.md#reproduce-an-observation).
