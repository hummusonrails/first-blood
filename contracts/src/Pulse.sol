// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice One call, one log. The offchain matcher also binds the transaction
/// hash, so a copied pulse ID cannot impersonate someone else's pulse.
contract PulseEmitter {
    event Pulse(bytes32 indexed id);

    function pulse(bytes32 id) external {
        emit Pulse(id);
    }
}
