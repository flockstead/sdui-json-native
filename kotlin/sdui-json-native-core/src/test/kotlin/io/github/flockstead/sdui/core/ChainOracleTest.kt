package io.github.flockstead.sdui.core

import java.io.File
import java.util.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/** 重なった列の「今の `state`」と「保存する `state`」を、でたらめな操作の列で正解と比べる（作りは `ChainOracle.kt`）。 */
class ChainOracleTest {
    /** `-Dsdui.chainWalks=100000` で、いつもより多く回す。 */
    @Test
    fun randomWalksMatchTheModel() {
        repeat(Integer.getInteger("sdui.chainWalks", 2_000)) { seed ->
            val (world, ops) = history(seed)
            chainDisagreement(world, ops) ?: return@repeat
            val small = shrinkChainOps(ops) { chainDisagreement(world, it) != null }
            fail("seed $seed: ${chainDisagreement(world, small)}\nactions ${world.actions.mapValues { it.value.json().canonicalJson }}")
        }
    }

    /** Swift も読む表が、いまの正解の計算と同じか。違えば、失敗の文に出る場所の中身で置き換える。 */
    @Test
    fun sharedTableIsUpToDate() {
        val rows = generateSequence(0) { it + 1 }.map { seed -> history(seed).let { (world, ops) -> chainRow("walk $seed", world, ops) } }
            // 途中の値を外すものだけ。書く前に無かったキーは null で残るので、正解と形が違う。それも除く。
            .filter { row -> row["saved"] != row["live"] && row["live"]?.get("m")?.objectValue?.keys == row["state"]?.get("m")?.objectValue?.keys }
            .take(ROWS).joinToString(",\n") { "    ${it.canonicalJson}" }
        val expected = "{\n  \"description\": \"$DESCRIPTION\",\n  \"cases\": [\n$rows\n  ]\n}\n"
        val table = File(Samples.root, "events/unfinished-walks.json")
        if (!table.exists() || table.readText() != expected) {
            val made = File.createTempFile("unfinished-walks", ".json").apply { writeText(expected) }
            fail("schema/samples/events/unfinished-walks.json is not up to date; copy $made over it")
        }
    }

    /** 縮め方：食い違いの残る、いちばん短い列になる。 */
    @Test
    fun shrinksToTheSmallestFailure() {
        val (_, ops) = history(7)
        fun fails(list: List<ChainOp>) = list.any { it is ChainOp.Start && it.program.steps.any { s -> s is ChainStep.Ask } }
        assertTrue(fails(ops))
        val small = shrinkChainOps(ops, ::fails).single() as ChainOp.Start
        assertEquals(ChainProgram(listOf(ChainStep.Ask(slow = false, ok = emptyList(), fail = emptyList())), emptyList()), small.program)
    }

    private fun history(seed: Int) = ChainGenerator(Random(seed.toLong())).history(3 + seed % 8)

    private companion object {
        const val ROWS = 150
        const val DESCRIPTION = "でたらめに作った操作の列で、保存する state から途中の値を外す（形は unfinished.json と同じ）。" +
            "期待値は、Kotlin のテストの単純な計算（ChainOracle.kt）が決めた。手で直さず、ChainOracleTest の失敗の文のとおりに作り直す。"
    }
}
