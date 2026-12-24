/* eslint-env mocha */

const assert = require('assert')
const { Physics, PlayerState } = require('..')
const { Vec3 } = require('vec3')

describe('Client-side sprint modifiers', () => {
  for (const version of ['1.13.2', '1.21', '26.4', '26.4.1']) {
    const mcData = require('minecraft-data')(version)
    const Block = require('prismarine-block')(version)
    const world = {
      getBlock (pos) {
        const type = pos.y < 60 ? mcData.blocksByName.stone.id : mcData.blocksByName.air.id
        const block = new Block(type, 0, 0)
        block.position = pos
        return block
      }
    }
    const physics = Physics(mcData, world)
    const legacy = '662a6b8d-da3e-4c1c-8813-96ea6097278d'
    const modern = 'minecraft:sprinting'

    function player (modifiers) {
      return {
        entity: {
          position: new Vec3(0, 60, 0),
          velocity: new Vec3(0, 0, 0),
          onGround: true,
          yaw: 0,
          pitch: 0,
          effects: {},
          attributes: {
            [physics.movementSpeedAttribute]: { value: 0.1, modifiers }
          }
        },
        jumpTicks: 0,
        jumpQueued: false,
        fireworkRocketDuration: 0,
        version,
        inventory: { slots: [] }
      }
    }

    for (const identifiers of [[], [legacy], [modern], [legacy, modern]]) {
      for (const sprint of [false, true]) {
        it(`${version}: ${identifiers.join(', ') || 'no incoming sprint'} with local sprint ${sprint}`, () => {
          const modifiers = [
            { uuid: 'test:add', amount: 0.02, operation: 0 },
            { uuid: 'test:multiply-base', amount: 0.25, operation: 1 },
            { uuid: 'test:multiply-total', amount: 0.1, operation: 2 },
            ...identifiers.map(uuid => ({ uuid, amount: 0.3, operation: 2 }))
          ]
          const bot = player(modifiers)
          const snapshot = JSON.parse(JSON.stringify(bot.entity.attributes))
          const speedAttribute = bot.entity.attributes[physics.movementSpeedAttribute]
          const controls = { forward: true, back: false, left: false, right: false, jump: false, sneak: false, sprint }
          const state = new PlayerState(bot, controls)
          const baseline = new PlayerState(player([]), { ...controls, sprint: false })

          physics.simulatePlayer(baseline, world)
          physics.simulatePlayer(state, world).apply(bot)

          // (0.1 + 0.02) * 1.25 * 1.1, with exactly one local sprint boost.
          const speedRatio = 1.65 * (sprint ? 1.3 : 1)
          assert.ok(Math.abs(state.pos.z / baseline.pos.z - speedRatio) < 1e-12)
          assert.ok(Math.abs(state.vel.z / baseline.vel.z - speedRatio) < 1e-12)
          assert.deepStrictEqual(bot.entity.attributes, snapshot)

          const reference = new PlayerState(player(modifiers.filter(modifier => !identifiers.includes(modifier.uuid))), { ...controls })
          physics.simulatePlayer(reference, world)
          for (const localSprint of [sprint, sprint, !sprint, !sprint, sprint, sprint]) {
            controls.sprint = reference.control.sprint = localSprint
            physics.simulatePlayer(state, world).apply(bot)
            physics.simulatePlayer(reference, world)
            assert.deepStrictEqual(state.pos, reference.pos)
            assert.deepStrictEqual(state.vel, reference.vel)
            assert.deepStrictEqual(state.attributes, snapshot)
            assert.deepStrictEqual(bot.entity.attributes, snapshot)
            assert.strictEqual(bot.entity.attributes[physics.movementSpeedAttribute], speedAttribute)
            assert.strictEqual(speedAttribute.modifiers, modifiers)
          }
        })
      }
    }

    if (version === '26.4' || version === '26.4.1') {
      it(`${version}: brittle ice is as slippery as ice, unlike packed ice bricks`, () => {
        function coast (floor) {
          const ground = Block.fromStateId(mcData.blocksByName[floor].defaultState)
          const iceWorld = {
            getBlock (pos) {
              const block = pos.y < 60 ? Block.fromStateId(ground.stateId) : world.getBlock(pos)
              block.position = pos
              return block
            }
          }
          const bot = player([])
          bot.entity.velocity.x = 0.2
          const state = new PlayerState(bot, { forward: false, back: false, left: false, right: false })
          return physics.simulatePlayer(state, iceWorld).vel.x
        }
        assert.strictEqual(coast('brittle_ice'), coast('ice'))
        assert.strictEqual(coast('packed_ice_bricks'), coast('stone'))
        assert.ok(coast('brittle_ice') > coast('packed_ice_bricks'))
      })
    }
  }
})
