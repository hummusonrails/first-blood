// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PulseEmitter} from "../src/Pulse.sol";

interface Vm {
    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);
}

contract PulseTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    PulseEmitter private emitter = new PulseEmitter();

    function testFuzzExactlyOneIndexedPulse(bytes32 id) public {
        vm.recordLogs();
        emitter.pulse(id);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        require(logs.length == 1 && logs[0].emitter == address(emitter), "unexpected emitter");
        require(logs[0].topics.length == 2, "unexpected fields");
        require(logs[0].topics[0] == keccak256("Pulse(bytes32)"), "wrong signature");
        require(logs[0].topics[1] == id && logs[0].data.length == 0, "wrong pulse");
    }

    function testCannotDeposit() public {
        (bool ok,) = address(emitter).call{value: 1}(abi.encodeCall(PulseEmitter.pulse, (bytes32(0))));
        require(!ok, "accepted ETH");
    }
}
