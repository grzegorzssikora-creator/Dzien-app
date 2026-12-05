from copy import copy
from openpyxl.utils.cell import get_column_letter, range_boundaries

def insert_after(sheet, row, values):
    shifted = []
    for merged in list(sheet.merged_cells.ranges):
        if merged.min_row > row:
            shifted.append(copy(merged))
            sheet.unmerge_cells(str(merged))
    for index in sorted(sheet.row_dimensions.keys(), reverse=True):
        if index > row:
            dim = sheet.row_dimensions.pop(index)
            dim.index = index + 1
            sheet.row_dimensions[index+1] = dim
    sheet.insert_rows(row+1)
    if row in sheet.row_dimensions:
        dim = copy(sheet.row_dimensions[row])
        dim.index = row+1
        sheet.row_dimensions[row+1] = dim
    for col, value in enumerate(values, 1):
        cell = sheet.cell(row+1,col,value)
        cell._style = copy(sheet.cell(row,col)._style)
    for merged in shifted:
        merged.shift(row_shift=1)
        sheet.merge_cells(str(merged))
    left, top, right, _ = range_boundaries(sheet.auto_filter.ref)
    sheet.auto_filter.ref = f'{get_column_letter(left)}{top}:{get_column_letter(right)}{sheet.max_row}'

