package io.github.flockstead.sdui.core

import java.util.Random

/*
 * 重なった列の「今の state」と「保存する state」を、でたらめな操作の列で確かめる道具（仕様 2.1 節・9 節）。
 *
 * - 操作の列（ChainOp）を乱数で作り、本物（SduiActionRunner・SduiChainActivity。ChainWalk が動かす）と、単純に書いた正解
 *   （ChainModel）の答えを 1 手ごとに比べる。食い違ったら、食い違いが残る間、列を短くしていく（shrinkChainOps）。
 * - 正解の計算は本物のコードを使わない。使うのは JSON の値の型だけ。
 * - 同じ列の一部を共有の表 `schema/samples/events/unfinished-walks.json` に書き出し、Swift のテストも読む。
 */

/** 列の 1 手。path は表と同じ書き方（`m.${state.a}` のように式も書ける）。 */
internal sealed interface ChainStep {
    data class Write(val path: String, val value: JsonValue) : ChainStep

    /** 返事を待つ。[slow] は、取り消してもすぐには止まらない。 */
    data class Ask(val slow: Boolean, val ok: List<ChainStep>, val fail: List<ChainStep>) : ChainStep

    /** `state` の `a` が `b` より小さければ [yes]、違えば [no]。 */
    data class Branch(val yes: List<ChainStep>, val no: List<ChainStep>) : ChainStep

    data class Call(val name: String) : ChainStep

    /** 失敗する（アプリが断る）。 */
    data object Fail : ChainStep
}

internal data class ChainProgram(val steps: List<ChainStep>, val finally: List<ChainStep>)

/** 操作。列は始めたときの番号で指す。無い列・もう待っていない列への操作は、何もしない。 */
internal sealed interface ChainOp {
    data class Start(val id: Int, val program: ChainProgram) : ChainOp

    data class Answer(val id: Int, val ok: Boolean) : ChainOp

    data class Cancel(val id: Int) : ChainOp

    /** 取り消したのに返事を待っていた列が、やっと止まる。 */
    data class Settle(val id: Int) : ChainOp

    data class Input(val path: String, val value: JsonValue) : ChainOp
}

internal class ChainWorld(val state: JsonValue, val actions: Map<String, ChainProgram>)

/**
 * 正解。`state` への書き込みを始めから全部覚え、保存する `state` は「書いた列がこれから書き直しうるものを除いて、初めから書き直した値」とする。
 */
internal class ChainModel(private val world: ChainWorld) {
    private class Log(val chain: Chain?, val written: String, val path: List<String>, val value: JsonValue)

    /** これから実行するもの（外側から順）。[fin] は、その列の終わりに実行する `finally`。 */
    private class Frame(var rest: List<ChainStep>, var fin: List<ChainStep>)

    /** [index] は、表の何手目に始めたか。 */
    private class Chain(private val index: Int) {
        val frames = ArrayList<Frame>()
        var waiting: ChainStep.Ask? = null
        var cancelled = false

        /** 取り消したのに、まだ止まっていない。 */
        var late = false

        fun skipRest() = frames.forEach { it.rest = emptyList() }

        fun number() = JsonValue.Number(index.toDouble())
    }

    /** 表に書いた手の数。 */
    private var steps = 0
    private val log = ArrayList<Log>()
    private val chains = HashMap<Int, Chain>()

    /** 操作を 1 つ行い、共有の表の 1 手にして返す。無い列・もう待っていない列への操作は、何もせず null。 */
    fun apply(op: ChainOp): JsonValue? = when (op) {
        is ChainOp.Input -> {
            log += Log(null, op.path, op.path.split("."), op.value)
            step("input" to JsonValue.Str(op.path), "value" to op.value)
        }
        is ChainOp.Start -> {
            val chain = Chain(steps)
            chains[op.id] = chain
            chain.frames += Frame(op.program.steps, op.program.finally)
            proceed(chain)
            step("run" to op.program.json())
        }
        is ChainOp.Answer -> chains[op.id]?.let { chain -> chain.waiting?.takeIf { !chain.cancelled }?.let { answer(chain, it, op.ok) } }
        is ChainOp.Cancel -> chains[op.id]?.takeIf { it.waiting != null && !it.cancelled }?.let { chain ->
            chain.cancelled = true
            chain.late = chain.waiting?.slow == true
            step("cancel" to chain.number(), *(if (chain.late) arrayOf("late" to JsonValue.Bool(true)) else emptyArray()))
        }
        is ChainOp.Settle -> chains[op.id]?.takeIf { it.late }?.let { chain ->
            chain.late = false
            step("finish" to chain.number())
        }
    }

    private fun step(vararg fields: Pair<String, JsonValue>): JsonValue = JsonValue.Object(mapOf(*fields)).also { steps++ }

    private fun answer(chain: Chain, ask: ChainStep.Ask, ok: Boolean): JsonValue {
        chain.waiting = null
        if (ok) {
            chain.frames += Frame(ask.ok, emptyList())
        } else {
            // 失敗の列を実行し、残りを飛ばして、外側の finally だけを実行する。
            chain.skipRest()
            chain.frames += Frame(ask.fail, emptyList())
        }
        proceed(chain)
        return step("answer" to chain.number(), "ok" to JsonValue.Bool(ok))
    }

    private fun proceed(chain: Chain) {
        while (chain.waiting == null) {
            val frame = chain.frames.lastOrNull() ?: return
            if (frame.rest.isEmpty()) {
                if (frame.fin.isEmpty()) {
                    chain.frames.removeAt(chain.frames.lastIndex)
                } else {
                    frame.rest = frame.fin
                    frame.fin = emptyList()
                }
                continue
            }
            val step = frame.rest.first()
            frame.rest = frame.rest.drop(1)
            when (step) {
                is ChainStep.Write -> log += Log(chain, step.path, resolve(step.path), step.value)
                is ChainStep.Ask -> chain.waiting = step
                is ChainStep.Branch -> chain.frames += Frame(if (number("a") < number("b")) step.yes else step.no, emptyList())
                is ChainStep.Call -> world.actions.getValue(step.name).let { chain.frames += Frame(it.steps, it.finally) }
                ChainStep.Fail -> chain.skipRest()
            }
        }
    }

    private fun resolve(path: String): List<String> =
        Regex("""\$\{state\.(\w+)\}""").replace(path) { m -> number(m.groupValues[1]).toInt().toString() }.split(".")

    private fun number(key: String): Double = (at(live(), listOf(key)) as JsonValue.Number).value

    fun live(): JsonValue = log.fold(world.state) { state, w -> put(state, w.path, w.value) }

    fun saved(): JsonValue = log.filter { it.chain == null || !mayRewrite(it.chain, it) }.fold(world.state) { state, w -> put(state, w.path, w.value) }

    /** 列がこれから、同じ書き先か、重なる所に書きうるか。 */
    private fun mayRewrite(chain: Chain, write: Log): Boolean {
        val called = HashSet<String>()

        fun any(steps: List<ChainStep>): Boolean = steps.any { s ->
            when (s) {
                is ChainStep.Write -> s.path == write.written || ("$" !in s.path && overlaps(s.path.split("."), write.path))
                is ChainStep.Ask -> any(s.ok) || any(s.fail)
                is ChainStep.Branch -> any(s.yes) || any(s.no)
                is ChainStep.Call -> called.add(s.name) && world.actions.getValue(s.name).let { any(it.steps) || any(it.finally) }
                ChainStep.Fail -> false
            }
        }
        return chain.waiting?.let { any(it.ok) || any(it.fail) } == true || chain.frames.any { any(it.rest) || any(it.fin) }
    }

    private fun overlaps(a: List<String>, b: List<String>): Boolean = a.zip(b).all { (x, y) -> x == y }

    private fun at(value: JsonValue, path: List<String>): JsonValue =
        path.fold(value) { v, k -> (v as? JsonValue.Object)?.fields?.get(k) ?: JsonValue.Null }

    private fun put(into: JsonValue, path: List<String>, value: JsonValue): JsonValue {
        if (path.isEmpty()) return value
        val fields = (into as? JsonValue.Object)?.fields.orEmpty()
        return JsonValue.Object(fields + (path.first() to put(fields[path.first()] ?: JsonValue.Null, path.drop(1), value)))
    }
}

/** 食い違い（どの手の後で、何が違ったか）。無ければ null。 */
internal fun chainDisagreement(world: ChainWorld, ops: List<ChainOp>): String? {
    val model = ChainModel(world)
    ChainWalk("walk", world.state, world.actions.mapValues { it.value.json() }).use { walk ->
        val steps = ArrayList<JsonValue>()
        for (op in ops) {
            steps += model.apply(op) ?: continue
            try {
                walk.apply(steps.last())
            } catch (e: AssertionError) {
                return e.message
            }
            for ((name, expected, actual) in listOf(Triple("live", model.live(), walk.live), Triple("saved", model.saved(), walk.saved))) {
                if (expected.withoutNulls() != actual.withoutNulls()) {
                    return "$name: expected ${expected.canonicalJson}, got ${actual.canonicalJson} after\n${steps.joinToString("\n") { it.canonicalJson }}"
                }
            }
        }
    }
    return null
}

/** 共有の表の 1 行。 */
internal fun chainRow(name: String, world: ChainWorld, ops: List<ChainOp>): JsonValue {
    val model = ChainModel(world)
    val steps = ops.mapNotNull(model::apply)
    return JsonValue.Object(
        mapOf(
            "name" to JsonValue.Str(name),
            "state" to world.state,
            "actions" to JsonValue.Object(world.actions.mapValues { it.value.json() }),
            "steps" to JsonValue.Array(steps),
            "live" to model.live(),
            "saved" to model.saved(),
        ),
    )
}

/** 無いキーと `null` は、式からは同じに見えるので分けない。 */
private fun JsonValue.withoutNulls(): JsonValue =
    if (this is JsonValue.Object) JsonValue.Object(fields.filterValues { it != JsonValue.Null }.mapValues { it.value.withoutNulls() }) else this

/** 食い違いが残る間、操作・列の中の手を 1 つずつ減らす。 */
internal fun shrinkChainOps(ops: List<ChainOp>, fails: (List<ChainOp>) -> Boolean): List<ChainOp> {
    var best = ops
    while (true) {
        best = smallerLists(best) { if (it is ChainOp.Start) smallerPrograms(it.program).map { p -> it.copy(program = p) } else emptySequence() }
            .firstOrNull(fails) ?: return best
    }
}

/** 1 つ消したもの・1 つを小さくしたもの。 */
private fun <T> smallerLists(list: List<T>, smaller: (T) -> Sequence<T>): Sequence<List<T>> =
    list.indices.asSequence().map { i -> list.filterIndexed { j, _ -> j != i } } +
        list.indices.asSequence().flatMap { i -> smaller(list[i]).map { s -> list.mapIndexed { j, x -> if (j == i) s else x } } }

private fun smallerPrograms(p: ChainProgram): Sequence<ChainProgram> =
    smallerSteps(p.steps).map { p.copy(steps = it) } + smallerSteps(p.finally).map { p.copy(finally = it) }

private fun smallerSteps(steps: List<ChainStep>): Sequence<List<ChainStep>> =
    // 分岐は中身で置き換えてもみる。
    steps.indices.asSequence().flatMap { i ->
        val inner = when (val s = steps[i]) {
            is ChainStep.Branch -> sequenceOf(s.yes, s.no)
            is ChainStep.Ask, is ChainStep.Call, ChainStep.Fail, is ChainStep.Write -> emptySequence()
        }
        inner.map { steps.take(i) + it + steps.drop(i + 1) }
    } + smallerLists(steps) { s ->
        when (s) {
            is ChainStep.Ask -> (if (s.slow) sequenceOf(s.copy(slow = false)) else emptySequence()) +
                smallerSteps(s.ok).map { s.copy(ok = it) } + smallerSteps(s.fail).map { s.copy(fail = it) }
            is ChainStep.Branch -> smallerSteps(s.yes).map { s.copy(yes = it) } + smallerSteps(s.no).map { s.copy(no = it) }
            is ChainStep.Call, ChainStep.Fail, is ChainStep.Write -> emptySequence()
        }
    }

/**
 * 操作の列を乱数で作る。書く値は書くたびに違う：本物は「今の値が、列の書いた値のままか」で見分ける（仕様 2.1 節）ので、
 * 別の人が同じ値を書いたときの答えは、正解の側でも決められない。
 */
internal class ChainGenerator(private val random: Random) {
    private var next = 10
    private val actions = LinkedHashMap<String, ChainProgram>()

    private fun number() = JsonValue.Number((if (random.nextBoolean()) next++ else -next++).toDouble())

    private fun pick(from: List<String>): String = from[random.nextInt(from.size)]

    private fun steps(depth: Int, max: Int): List<ChainStep> = List(random.nextInt(max + 1)) {
        when (random.nextInt(if (depth > 0) 12 else 6)) {
            in 0..4 -> pick(PATHS).let { ChainStep.Write(it, number()) }
            5 -> ChainStep.Fail
            in 6..8 -> ask(depth - 1)
            9 -> ChainStep.Branch(steps(depth - 1, 2), steps(depth - 1, 2))
            else -> ChainProgram(steps(depth - 1, 2), steps(depth - 1, 2)).let { body ->
                val name = "f${actions.size}"
                actions[name] = body
                ChainStep.Call(name)
            }
        }
    }

    private fun ask(depth: Int) = ChainStep.Ask(random.nextBoolean(), steps(depth, 2), steps(depth, 2))

    /** 新しい 3 つの列のどれか（重なっている間に当たりやすいように）。 */
    private fun recent(started: Int): Int = started - 1 - random.nextInt(minOf(started, 3))

    private fun ops(length: Int): List<ChainOp> {
        var started = 0
        return List(length) {
            when (random.nextInt(if (started == 0) 1 else 9)) {
                in 0..2 -> ChainOp.Start(started++, ChainProgram(steps(2, 3) + ask(1), steps(0, 2)))
                in 3..4 -> ChainOp.Answer(recent(started), random.nextInt(3) > 0)
                5 -> ChainOp.Cancel(recent(started))
                in 6..7 -> ChainOp.Settle(recent(started))
                else -> pick(PATHS.filter { "$" !in it }).let { ChainOp.Input(it, number()) }
            }
        }
    }

    fun history(length: Int): Pair<ChainWorld, List<ChainOp>> {
        val ops = ops(length)
        return ChainWorld(JsonValue.parse("""{"a": 0, "b": 1, "o": {"x": 2, "y": 3}, "m": {"0": 5, "1": 6}}"""), actions) to ops
    }

    companion object {
        /**
         * 列どうしがぶつかるよう、`b` を多くする。「片方がもう片方の中」になる書き先（`o` と `o.x`）は入れない：`o` を書いた列の
         * 途中に `o.x` を書かれると、本物は `o` に触らない（仕様 2.1 節）ので、正解と違ってよい。
         */
        val PATHS = listOf("a", "b", "b", "b", "b", "o.x", "m.\${state.a}", "m.1")
    }
}

/** 列の JSON（表と同じ書き方）。 */
internal fun List<ChainStep>.json(): JsonValue = JsonValue.Array(
    map { s ->
        when (s) {
            is ChainStep.Write -> action("setState", "path" to JsonValue.Str(s.path), "value" to s.value)
            is ChainStep.Ask -> action("request", "request" to JsonValue.Object(mapOf("path" to JsonValue.Str(if (s.slow) "slow" else "wait"))), "onSuccess" to s.ok.json(), "onFailure" to s.fail.json())
            is ChainStep.Branch ->
                action("if", "condition" to JsonValue.Str("\${state.a < state.b}"), "then" to s.yes.json(), "else" to s.no.json())
            is ChainStep.Call -> action("call", "name" to JsonValue.Str(s.name))
            ChainStep.Fail -> action("openURL", "url" to JsonValue.Str("fail"))
        }
    },
)

internal fun ChainProgram.json(): JsonValue = JsonValue.Object(mapOf("do" to steps.json(), "finally" to finally.json()))

private fun action(type: String, vararg fields: Pair<String, JsonValue>): JsonValue = JsonValue.Object(mapOf("type" to JsonValue.Str(type), *fields))
