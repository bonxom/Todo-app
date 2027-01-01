package click.orbittodo.android.feature.categories

import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Task

internal fun category(
    id: String,
    name: String,
    description: String? = null,
): Category = Category(id = id, name = name, description = description)

internal fun defaultCategory(): Category = category("default", "Uncategorized")

internal fun task(
    id: String,
    categoryId: String,
    title: String,
): Task = Task(id = id, title = title, categoryId = categoryId)
