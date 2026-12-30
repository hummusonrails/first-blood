// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Installed only in an isolated Anvil chain by the browser test. These cover
// the calls First Blood makes and are not implementations of the live contracts.
contract FixtureAsset {
    string public constant symbol = "TEST";
    uint8 public constant decimals = 6;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) private spent;

    function balanceOf(address owner) external view returns (uint256) {
        return 25e6 - spent[owner];
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address owner, address recipient, uint256 amount) external returns (bool) {
        require(recipient == msg.sender);
        allowance[owner][msg.sender] -= amount;
        spent[owner] += amount;
        require(spent[owner] <= 25e6);
        return true;
    }
}

contract FixtureTickets {
    address public constant token = 0xca202b90454Db321256Cd84531Dd4929561d1e00;
    uint256 public constant maxTicketsPerRound = 10;
    uint256 public constant grandfatherPeriodEnd = 0;
    uint256 public ticketsSoldThisRound;
    uint256 public priceIncrease;
    uint256 public elapsed;
    mapping(address => uint256) private purchased;
    mapping(address => uint256) private deposited;

    event TicketsPurchased(
        address indexed buyer,
        uint256 indexed round,
        bytes32 indexed apiKeyHash,
        uint256 price,
        uint256 numTickets,
        uint256 numTicketsDesired
    );

    function roundEnd() external view returns (uint256) {
        return block.timestamp + 300;
    }

    function roundNumber() public view returns (uint256) {
        return 42 + elapsed;
    }

    function thisRoundTicketCount(address owner) public view returns (uint256) {
        return elapsed == 0 ? purchased[owner] : 0;
    }

    function grandfatherCount(address owner) external view returns (uint256) {
        return elapsed == 1 ? purchased[owner] : 0;
    }

    function currentPrice() public view returns (uint256) {
        return 17e6 + priceIncrease;
    }

    function tokenBalance(address buyer) public view returns (uint256) {
        return 2e6 + deposited[buyer] - purchased[buyer] * currentPrice();
    }

    function depositToken(uint256 amount) external {
        require(FixtureAsset(token).transferFrom(msg.sender, address(this), amount));
        deposited[msg.sender] += amount;
    }

    function purchaseTickets(uint256 round, uint256 price, uint256 count, bytes32 digest) external {
        require(roundNumber() == round && currentPrice() == price && count == 1);
        require(tokenBalance(msg.sender) >= price && thisRoundTicketCount(msg.sender) == 0);
        purchased[msg.sender]++;
        ticketsSoldThisRound++;
        emit TicketsPurchased(msg.sender, round, digest, price, 1, 1);
    }
}
