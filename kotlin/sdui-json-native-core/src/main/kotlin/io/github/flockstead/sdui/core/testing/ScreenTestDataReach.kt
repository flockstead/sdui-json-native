package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.document.SduiNode

/**
 * 画面のテストの `setData` が書ける名前（仕様 11.5 節。引き方は画面と同じく、その場所から見える `data`）。[screen] は画面の `data` と
 * `given.data`・`data` の手順で値を渡した名前、[path] は手順で指したノードまでの道（`onResult` は画面の `data` で走るので空）。
 */
internal class ScreenTestDataReach(val screen: MutableSet<String>) {
    var path: List<SduiNode> = emptyList()

    fun sees(name: String): Boolean = name in screen || path.any { name in it.data }
}
