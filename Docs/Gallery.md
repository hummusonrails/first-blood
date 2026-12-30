# Gallery

[Run the demo](https://hummusonrails.github.io/first-blood/) · [Set up Sepolia](Getting-started.md) · [How timing works](Architecture.md)

## Read the peaks

The red trace represents Fast Feed. The neutral trace represents standard RPC. In sample #008 the gap is 179.4 ms. Drag the timeline until the first peak appears and the second one is still ahead.

[![The desktop monitor on sample pulse 008](Images/monitor.png)](Images/monitor.png)

## Check the other outcome

[Play #005](https://hummusonrails.github.io/first-blood/#sample=5). The negative gap means standard RPC came in first. The summary uses all completed pairs in the current source.

[![Replay with a standard RPC win above the pulse history](Images/history.png)](Images/history.png)

## Time the parser

Open **Where does the speed come from?** Compare a stream full of matches with one containing 510 unrelated transactions. Numbers below are local browser measurements on synthetic inputs. Run the benchmark for results on your own machine.

[![Expanded engineering notes and three parser timings](Images/benchmark.png)](Images/benchmark.png)

## Replay on a phone

Both lanes keep the same millisecond axis. The theme switch lives beside the GitHub link.

<p align="center">
  <a href="Images/phone.png"><img src="Images/phone.png" width="350" alt="Sample pulse in light mode on a phone"></a>
</p>

These are actual browser screenshots of sample mode. See the [artwork notes](Artwork.md) and [screenshot instructions](Testing.md#reproduce-an-observation).
